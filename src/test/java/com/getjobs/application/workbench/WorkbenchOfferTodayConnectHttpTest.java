package com.getjobs.application.workbench;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class WorkbenchOfferTodayConnectHttpTest {
    static final String CONNECT = "/api/workbench/offertoday/connect";
    @TempDir Path root;
    final ObjectMapper json = new ObjectMapper();

    @Test void onlyAnExplicitLocalPostRunsTheFixedConnectCommand() throws Exception {
        var service = service();
        var callLog = root.resolve("arguments.json");
        var reply = root.resolve("reply.json");
        Files.writeString(reply, "{\"status\":\"connected\",\"session\":\"synthetic-session\"}");
        try (var runner = runner(service, callLog, reply, 5)) {
            var http = http(service, runner);
            var before = service.readState();
            http.perform(get("/api/workbench/review-cards?channel=OFFERTODAY")).andExpect(status().isOk());
            http.perform(get("/api/workbench/state?refreshMatching=false")).andExpect(status().isOk());
            http.perform(post(CONNECT).header("Origin", "https://fixture.example.test")).andExpect(status().isForbidden());
            assertFalse(Files.exists(callLog));

            http.perform(post(CONNECT + "?command=send").contentType("application/json")
                            .content("{\"command\":\"apply\",\"args\":[\"fixture\"]}"))
                    .andExpect(status().isOk()).andExpect(content().json("{\"status\":\"ATTACHED\"}", true));
            assertEquals(json.readTree("[\"connect\"]"), json.readTree(Files.readString(callLog)));
            assertEquals(before, service.readState());
            assertFalse(runner.runtime().path("busy").asBoolean());
        }
    }

    @Test void connectionRequiresAConfirmationAndReleasesTheSlotAfterFailure() throws Exception {
        var service = service();
        var callLog = root.resolve("arguments.json");
        var reply = root.resolve("reply.json");
        try (var runner = runner(service, callLog, reply, 1)) {
            var http = http(service, runner);
            // Exit zero alone does not confirm attachment.
            Files.writeString(reply, "{\"status\":\"NEEDS_INPUT\"}");
            http.perform(post(CONNECT)).andExpect(status().isConflict()).andExpect(jsonPath("$.error").exists());

            Files.writeString(reply, "timeout");
            http.perform(post(CONNECT)).andExpect(status().isConflict()).andExpect(jsonPath("$.error").value(
                    org.hamcrest.Matchers.containsString("超时")));

            Files.writeString(reply, "{\"status\":\"connected\",\"session\":\"synthetic-session\"}");
            http.perform(post(CONNECT)).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("ATTACHED"));
        }
    }

    @Test void unconfiguredCommandReturnsAConflict() throws Exception {
        var service = service();
        try (var runner = new WorkbenchRunner(service, List.of(), "http://127.0.0.1:1", 5)) {
            http(service, runner).perform(post(CONNECT)).andExpect(status().isConflict())
                    .andExpect(jsonPath("$.error").value(org.hamcrest.Matchers.containsString("配置")));
        }
    }

    @Test void attachTimeoutAllowsTheCliToStopItsDetachedRelay() throws Exception {
        var cli = root.resolve("playwright-cli");
        Files.writeString(cli, """
                #!/usr/bin/env python3
                import pathlib, signal, subprocess, sys, time
                assert sys.argv[1:] == ['--json', '-s=fixture', 'attach', '--extension=chrome']
                relay = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(4)'], start_new_session=True)
                stopping = False
                def stop(*_):
                    global stopping
                    stopping = True
                signal.signal(signal.SIGTERM, stop)
                while relay.poll() is None:
                    if stopping:
                        relay.terminate()
                        relay.wait()
                        pathlib.Path('relay-stopped').touch()
                        sys.exit(2)
                    time.sleep(0.02)
                """);
        Files.setPosixFilePermissions(cli, PosixFilePermissions.fromString("rwx------"));
        // Use the real connect command, replacing only its authorization wait and Playwright CLI.
        var bootstrap = """
                import os, sys
                sys.path.insert(0, sys.argv.pop(1))
                workspace = sys.argv.pop(1)
                os.environ['OFFERTODAY_BROWSER_WORKDIR'] = workspace
                os.environ['OFFERTODAY_BROWSER_SESSION'] = 'fixture'
                os.environ['PATH'] = workspace + os.pathsep + os.environ['PATH']
                from offertoday import ExistingBrowserAdapter, main
                call = ExistingBrowserAdapter._cli
                def cli(self, *args, timeout=45):
                    return call(self, *args, timeout=1 if args[0] == 'attach' else timeout)
                ExistingBrowserAdapter._cli = cli
                sys.exit(main())
                """;
        var command = List.of("python3", "-B", "-c", bootstrap, Path.of("scripts/offertoday").toAbsolutePath().toString(), root.toString());
        var service = service();
        try (var runner = new WorkbenchRunner(service, List.of(), command, "http://127.0.0.1:1", 10)) {
            http(service, runner).perform(post(CONNECT)).andExpect(status().isConflict());
            assertTrue(Files.exists(root.resolve("relay-stopped")), "CLI must forward termination and reap its own relay");
            assertFalse(runner.runtime().path("busy").asBoolean());
        }
    }

    private WorkbenchService service() {
        return new WorkbenchService(root.resolve("store"), root.resolve("unused-fixture"), json);
    }

    private WorkbenchRunner runner(WorkbenchService service, Path callLog, Path reply, long timeout) throws Exception {
        var script = root.resolve("synthetic-connect.py");
        Files.writeString(script, """
                import json, pathlib, sys, time
                pathlib.Path(sys.argv[1]).write_text(json.dumps(sys.argv[3:]))
                reply = pathlib.Path(sys.argv[2]).read_text()
                if reply == 'timeout':
                    time.sleep(60)
                print(reply)
                """);
        return new WorkbenchRunner(service, List.of(), List.of("python3", script.toString(), callLog.toString(), reply.toString()),
                "http://127.0.0.1:1", timeout);
    }

    private MockMvc http(WorkbenchService service, WorkbenchRunner runner) {
        return MockMvcBuilders.standaloneSetup(new WorkbenchController(service, runner))
                .addFilters(new WorkbenchLocalOnlyFilter()).build();
    }
}
