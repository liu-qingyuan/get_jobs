package com.getjobs.application.workbench;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.DriverManager;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class WorkbenchStateHttpTest {
    @TempDir Path root;
    final ObjectMapper json = new ObjectMapper();
    static final String STATE = "/api/workbench/state";
    static final String READ_ONLY = STATE + "?refreshMatching=false";

    @Test void stateModesCanAlternateWithoutRefreshingOrChangingTheReadOnlySnapshot() throws Exception {
        var service = new WorkbenchService(root, root.resolve("legacy"), json);
        var fact = service.saveFact(json.createObjectNode().put("key", "fixture").put("label", "Fixture")
                .put("value", "Synthetic project").put("scope", "COMMON").put("confirmed", true));
        var runner = mock(WorkbenchRunner.class);
        when(runner.runtime()).thenReturn(json.createObjectNode().put("busy", false));
        var http = http(service, runner);
        var calls = inOrder(runner);

        var snapshot = state(http, READ_ONLY);
        calls.verify(runner).runtime();
        verifyNoMoreInteractions(runner);
        assertEquals(fact, snapshot.at("/facts/0"));

        assertEquals(snapshot, state(http, STATE));
        calls.verify(runner).refreshMatching();
        calls.verify(runner).runtime();
        assertEquals(snapshot, state(http, READ_ONLY));
        calls.verify(runner).runtime();
        assertEquals(snapshot, state(http, STATE + "?refreshMatching=true"));
        calls.verify(runner).refreshMatching();
        calls.verify(runner).runtime();

        // Another connection owns the write reservation. A read transaction can still see the committed snapshot.
        try (var writer = DriverManager.getConnection("jdbc:sqlite:" + root.resolve("workbench.db"));
             var statement = writer.createStatement()) {
            statement.execute("BEGIN IMMEDIATE");
            try {
                assertEquals(snapshot, state(http, READ_ONLY));
                calls.verify(runner).runtime();
            } finally {
                statement.execute("ROLLBACK");
            }
        }
        verifyNoMoreInteractions(runner);
    }

    @Test void unavailableStoreReturnsTheSame503ForAllStateModes() throws Exception {
        var service = new WorkbenchService(root, root.resolve("legacy"), json);
        var http = http(service, mock(WorkbenchRunner.class));
        Files.writeString(root.resolve("workbench.db"), "invalid fixture database");

        for (String path : List.of(STATE, READ_ONLY, STATE + "?refreshMatching=true")) {
            http.perform(get(path)).andExpect(status().isServiceUnavailable())
                    .andExpect(jsonPath("$.error").value("工作台暂不可用，请检查本机存储或执行器；未确认的结果不会记为成功"));
        }
    }

    private MockMvc http(WorkbenchService service, WorkbenchRunner runner) {
        return MockMvcBuilders.standaloneSetup(new WorkbenchController(service, runner))
                .addFilters(new WorkbenchLocalOnlyFilter()).build();
    }

    private JsonNode state(MockMvc http, String path) throws Exception {
        return json.readTree(http.perform(get(path)).andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray());
    }
}
