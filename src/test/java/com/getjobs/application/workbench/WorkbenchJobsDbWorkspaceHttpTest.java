package com.getjobs.application.workbench;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.DriverManager;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.TimeUnit;

import static org.awaitility.Awaitility.await;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class WorkbenchJobsDbWorkspaceHttpTest {
    private static final String LOGIN = "/api/workbench/jobsdb/login";
    private static final String READ_STATE = "/api/workbench/state?refreshMatching=false";
    @TempDir Path root;
    private final ObjectMapper json = new ObjectMapper();

    @Test void visibleLoginUsesFixedArgumentsAndClosedStdinAndReleasesTheRunnerSlot() throws Exception {
        Path profile = root.resolve("synthetic-profile");
        Path invoked = root.resolve("invoked.json");
        Path finish = root.resolve("finish");
        Path adapter = root.resolve("login.py");
        Files.writeString(adapter, """
                import json, pathlib, sys, time
                invoked, finish, command, data_flag, data, seconds_flag, seconds, status_flag, status = sys.argv[1:]
                assert (command, data_flag, seconds_flag, status_flag) == ('login', '--data-dir', '--visible-seconds', '--status-file')
                assert 1 <= int(seconds) <= 120
                assert sys.stdin.read() == ''
                target = pathlib.Path(status)
                def signal(value):
                    temporary = target.with_suffix('.tmp')
                    temporary.write_text(value)
                    temporary.replace(target)
                pathlib.Path(invoked).write_text(json.dumps(sys.argv[3:]))
                if pathlib.Path(finish).exists():
                    signal('PROFILE_IN_USE')
                    sys.exit(3)
                signal('WAITING_FOR_USER')
                while not pathlib.Path(finish).exists():
                    time.sleep(.02)
                signal('CONNECTED')
                """);
        var service = new WorkbenchService(root.resolve("store"), profile, json);
        var args = List.of("python3", adapter.toString(), invoked.toString(), finish.toString());
        try (var runner = new WorkbenchRunner(service, List.of(), List.of(), args, null, "http://127.0.0.1:1", 8)) {
            var http = MockMvcBuilders.standaloneSetup(new WorkbenchController(service, runner)).build();
            http.perform(get(LOGIN)).andExpect(status().isOk()).andExpect(jsonPath("$.profileStatus").value("PROFILE_MISSING"))
                    .andExpect(jsonPath("$.loginStatus").value("IDLE"));
            http.perform(get("/api/workbench/review-cards?channel=JOBSDB")).andExpect(status().isOk());
            http.perform(get(READ_STATE)).andExpect(status().isOk());
            assertFalse(Files.exists(invoked));
            assertFalse(Files.exists(profile));

            http.perform(post(LOGIN).contentType("application/json").content("{\"command\":\"apply\",\"dataDir\":\"ignored\"}"))
                    .andExpect(status().isAccepted()).andExpect(jsonPath("$.loginStatus").value("WAITING_FOR_USER"));
            var recorded = json.readTree(Files.readString(invoked));
            assertEquals(profile.toString(), recorded.get(2).asText());
            assertTrue(Path.of(recorded.get(6).asText()).startsWith(root.resolve("store")));
            http.perform(post(LOGIN)).andExpect(status().isConflict()).andExpect(jsonPath("$.reason").value("PROFILE_IN_USE"));
            Files.createFile(finish);
            await().atMost(Duration.ofSeconds(6)).until(() -> !runner.runtime().path("busy").asBoolean());
            http.perform(get(LOGIN)).andExpect(status().isOk()).andExpect(jsonPath("$.loginStatus").value("CONNECTED"));
            http.perform(post(LOGIN)).andExpect(status().isConflict()).andExpect(jsonPath("$.reason").value("PROFILE_IN_USE"));
            assertFalse(runner.runtime().path("busy").asBoolean());
            assertFalse(Files.exists(profile.resolve("applications.db")));
            http.perform(get(READ_STATE)).andExpect(status().isOk()).andExpect(jsonPath("$.tasks").isEmpty())
                    .andExpect(jsonPath("$.scope.usage.outbound").value(0));
        }
    }

    @Test void boundedLoginReportsAnOccupiedCliProfileBeforeAnyBrowserOrLedgerAccess() throws Exception {
        Path profile = Files.createDirectory(root.resolve("synthetic-profile"));
        Path locked = root.resolve("locked");
        Process holder = new ProcessBuilder("python3", "-c", """
                import fcntl, pathlib, sys
                with open(sys.argv[1], 'a') as profile_lock:
                    fcntl.lockf(profile_lock, fcntl.LOCK_EX)
                    pathlib.Path(sys.argv[2]).touch()
                    sys.stdin.read()
                """, profile.resolve("run.lock").toString(), locked.toString()).start();
        try {
            await().atMost(Duration.ofSeconds(4)).until(() -> Files.exists(locked));
            var service = new WorkbenchService(root.resolve("store"), profile, json);
            try (var runner = new WorkbenchRunner(service, List.of(), List.of(), List.of("python3", "scripts/jobsdb/jobsdb.py"),
                    null, "http://127.0.0.1:1", 8)) {
                var http = MockMvcBuilders.standaloneSetup(new WorkbenchController(service, runner)).build();
                http.perform(post(LOGIN)).andExpect(status().isConflict()).andExpect(jsonPath("$.reason").value("PROFILE_IN_USE"));
                assertTrue(holder.isAlive());
                assertFalse(Files.exists(profile.resolve("scrapling-profile")));
                assertFalse(Files.exists(profile.resolve("applications.db")));
            }
        } finally {
            holder.getOutputStream().close();
            if (!holder.waitFor(3, TimeUnit.SECONDS)) holder.destroyForcibly();
        }
    }

    @Test void expiredVisibleWindowLeavesTheSessionUnverifiedAndReleasesTheLease() throws Exception {
        Path script = root.resolve("stalled-login.py");
        Files.writeString(script, """
                import pathlib, sys, time
                target = pathlib.Path(sys.argv[-1])
                temporary = target.with_suffix('.tmp')
                temporary.write_text('WAITING_FOR_USER')
                temporary.replace(target)
                time.sleep(30)
                """);
        var service = new WorkbenchService(root.resolve("store"), root.resolve("synthetic-profile"), json);
        try (var runner = new WorkbenchRunner(service, List.of(), List.of(), List.of("python3", script.toString()),
                    null, "http://127.0.0.1:1", 2)) {
            var http = MockMvcBuilders.standaloneSetup(new WorkbenchController(service, runner)).build();
            http.perform(post(LOGIN)).andExpect(status().isAccepted()).andExpect(jsonPath("$.windowSeconds").value(2));
            await().atMost(Duration.ofSeconds(10)).until(() -> !runner.runtime().path("busy").asBoolean());
            http.perform(get(LOGIN)).andExpect(status().isOk()).andExpect(jsonPath("$.loginStatus").value("UNVERIFIED"));
            assertTrue(service.store.read(c -> service.store.list(c, "runner_process")).isEmpty());
        }
    }

    @Test void readOnlyStatePreservesNativeIdsSourcesAndHistoryLimitAndIsolatesLedgerFailure() throws Exception {
        Path legacy = Files.createDirectory(root.resolve("synthetic-ledger"));
        Path ledger = legacy.resolve("applications.db");
        try (var connection = DriverManager.getConnection("jdbc:sqlite:" + ledger);
             var sql = connection.createStatement()) {
            sql.executeUpdate("CREATE TABLE applications (job_id TEXT PRIMARY KEY, status TEXT, updated_at TEXT)");
            sql.executeUpdate("CREATE TABLE claim_provenance (job_id TEXT PRIMARY KEY, attempt_id TEXT, claimed_at TEXT, source TEXT)");
            sql.executeUpdate("INSERT INTO applications VALUES ('701','UNKNOWN','2026-01-02 00:00:00'), ('702','SUBMITTED','2026-01-01 00:00:00')");
            sql.executeUpdate("INSERT INTO claim_provenance VALUES ('701',' Exact-ID ','2026-01-02 00:00:00','workbench')");
            sql.executeUpdate("WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<100) " +
                    "INSERT INTO applications SELECT 'older-'||x,'SUBMITTED',datetime('2025-12-01','-'||x||' days') FROM n");
        }
        var service = new WorkbenchService(root.resolve("store"), legacy, json);
        var task = json.createObjectNode().put("id", "synthetic-task").put("attemptId", " Exact-ID ").put("state", "UNKNOWN")
                .put("channel", "JOBSDB").put("kind", "APPLICATION");
        service.store.write(c -> { service.store.save(c, "task", task); return null; });
        try (var runner = new WorkbenchRunner(service, List.of(), "http://127.0.0.1:1", 8)) {
            var http = MockMvcBuilders.standaloneSetup(new WorkbenchController(service, runner)).build();
            http.perform(get(READ_STATE)).andExpect(status().isOk())
                    .andExpect(jsonPath("$.tasks[0].attemptId").value(" Exact-ID "))
                    .andExpect(jsonPath("$.platforms.jobsdbHistory.length()").value(100))
                    .andExpect(jsonPath("$.platforms.jobsdbHistory[0].attemptId").value(" Exact-ID "))
                    .andExpect(jsonPath("$.platforms.jobsdbHistory[0].status").value("UNKNOWN"))
                    .andExpect(jsonPath("$.platforms.jobsdbHistory[1].provenance").value("ORIGINAL_LEDGER"))
                    .andExpect(jsonPath("$.platforms.jobsdbHistory[1].attemptId").doesNotExist());
            Files.writeString(ledger, "synthetic unreadable ledger");
            http.perform(get(READ_STATE)).andExpect(status().isOk()).andExpect(jsonPath("$.tasks[0].state").value("UNKNOWN"))
                    .andExpect(jsonPath("$.platforms.jobsdbError").isString()).andExpect(jsonPath("$.platforms.jobsdbHistory").isEmpty());
        }
    }
}
