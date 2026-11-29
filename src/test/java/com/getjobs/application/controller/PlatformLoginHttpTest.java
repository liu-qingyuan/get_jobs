package com.getjobs.application.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.getjobs.worker.manager.PlaywrightManager;
import com.getjobs.worker.service.BossJobService;
import com.microsoft.playwright.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.condition.DisabledOnOs;
import org.junit.jupiter.api.condition.OS;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.MockedStatic;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.net.InetAddress;
import java.nio.channels.FileChannel;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class PlatformLoginHttpTest {
    private static final List<String> PLATFORMS = List.of("boss", "liepin", "51job", "zhilian");
    private static final String CRASHED_PREFERENCES = "{\"profile\":{\"exit_type\":\"Crashed\",\"exited_cleanly\":false}}";
    @TempDir Path profile;

    @Test
    @DisabledOnOs(OS.WINDOWS)
    void aLiveProfileOwnerProducesAConflictBeforeChromeStarts() throws Exception {
        long pid = ProcessHandle.current().pid();
        Path lock = profile.resolve("SingletonLock");
        Path owner = Path.of(InetAddress.getLocalHost().getHostName() + "-" + pid);
        Files.createSymbolicLink(lock, owner);
        Path preferences = Files.createDirectory(profile.resolve("Default")).resolve("Preferences");
        Files.writeString(preferences, CRASHED_PREFERENCES);

        var manager = managerWithTempProfile();
        try {
            var http = loginHttp(manager, mock(BossJobService.class));
            manager.callOnPlaywright(() -> {
                try (var playwright = mockStatic(Playwright.class)) {
                    for (String platform : PLATFORMS) {
                        http.perform(post("/api/" + platform + "/login"))
                                .andExpect(status().isConflict())
                                .andExpect(jsonPath("$.reason").value("PROFILE_IN_USE"))
                                .andExpect(jsonPath("$.ownerPid").value(Math.toIntExact(pid)));
                    }
                    playwright.verifyNoInteractions();
                }
                return null;
            });
            assertEquals(owner, Files.readSymbolicLink(lock));
            assertEquals(CRASHED_PREFERENCES, Files.readString(preferences));
        } finally {
            manager.getPlaywrightExecutor().shutdownNow();
        }
    }

    @Test
    @DisabledOnOs(OS.WINDOWS)
    void aDeadProfileOwnerAllowsColdLoginAndLeavesTheLockForChrome() throws Exception {
        var exited = new ProcessBuilder("/bin/sh", "-c", "exit 0").start();
        assertTrue(exited.waitFor(5, TimeUnit.SECONDS));
        Path lock = profile.resolve("SingletonLock");
        Path owner = Path.of(InetAddress.getLocalHost().getHostName() + "-" + exited.pid());
        Files.createSymbolicLink(lock, owner);

        var manager = managerWithTempProfile();
        var driver = mock(Playwright.class);
        var chromium = mock(BrowserType.class);
        var context = mock(BrowserContext.class);
        when(driver.chromium()).thenReturn(chromium);
        when(context.newPage()).thenAnswer(call -> {
            var page = mock(Page.class);
            when(page.url()).thenReturn("about:blank");
            return page;
        });
        when(chromium.launchPersistentContext(eq(profile), any())).thenAnswer(call -> {
            assertEquals(owner, Files.readSymbolicLink(lock));
            return context;
        });

        try {
            var http = loginHttp(manager, mock(BossJobService.class));
            manager.callOnPlaywright(() -> {
                try (var playwright = mockDriver(driver)) {
                    http.perform(post("/api/liepin/login"))
                            .andExpect(status().isOk())
                            .andExpect(jsonPath("$.success").value(true));
                }
                return null;
            });
            verify(chromium).launchPersistentContext(eq(profile), any());
        } finally {
            manager.getPlaywrightExecutor().shutdownNow();
        }
    }

    @Test
    void startupLockWithUnknownOwnerReturnsConflictAndRemainsPresent() throws Exception {
        Path lock = profile.resolve(".getjobs-launch.lock");
        Path preferences = Files.createDirectory(profile.resolve("Default")).resolve("Preferences");
        Files.writeString(preferences, CRASHED_PREFERENCES);
        var manager = managerWithTempProfile();
        try (var channel = FileChannel.open(lock, StandardOpenOption.CREATE, StandardOpenOption.WRITE);
             var held = channel.lock()) {
            var http = loginHttp(manager, mock(BossJobService.class));
            manager.callOnPlaywright(() -> {
                try (var playwright = mockStatic(Playwright.class)) {
                    http.perform(post("/api/liepin/login"))
                            .andExpect(status().isConflict())
                            .andExpect(jsonPath("$.reason").value("PROFILE_IN_USE"))
                            .andExpect(jsonPath("$.ownerPid").doesNotExist());
                    playwright.verifyNoInteractions();
                }
                return null;
            });
            assertTrue(held.isValid());
            assertTrue(Files.isRegularFile(lock));
            assertEquals(CRASHED_PREFERENCES, Files.readString(preferences));
        } finally {
            manager.getPlaywrightExecutor().shutdownNow();
        }
    }

    @Test
    void browserLaunchRaceIsDistinctFromAnOrdinaryLaunchFailure() throws Exception {
        var manager = managerWithTempProfile();
        var driver = mock(Playwright.class);
        var chromium = mock(BrowserType.class);
        when(driver.chromium()).thenReturn(chromium);
        when(chromium.launchPersistentContext(eq(profile), any()))
                .thenThrow(new PlaywrightException("Failed to create /fixture/SingletonLock: File exists (17)"))
                .thenThrow(new PlaywrightException("Failed to create /fixture/SingletonLock: Permission denied (13)"));
        try {
            var http = loginHttp(manager, mock(BossJobService.class));
            manager.callOnPlaywright(() -> {
                try (var playwright = mockDriver(driver)) {
                    http.perform(post("/api/zhilian/login"))
                            .andExpect(status().isConflict())
                            .andExpect(jsonPath("$.reason").value("PROFILE_IN_USE"))
                            .andExpect(jsonPath("$.ownerPid").doesNotExist());
                    http.perform(post("/api/zhilian/login"))
                            .andExpect(status().isInternalServerError())
                            .andExpect(jsonPath("$.reason").doesNotExist());
                }
                return null;
            });
            verify(driver, times(2)).close();
        } finally {
            manager.getPlaywrightExecutor().shutdownNow();
        }
    }

    @Test
    @Timeout(15)
    void concurrentHttpRequestsOpenTheirOwnTabOnOnePlaywrightThread() throws Exception {
        var manager = managerWithTempProfile();
        var driver = mock(Playwright.class);
        var chromium = mock(BrowserType.class);
        var context = mock(BrowserContext.class);
        Path preferences = Files.createDirectory(profile.resolve("Default")).resolve("Preferences");
        Files.writeString(preferences, CRASHED_PREFERENCES);
        when(driver.chromium()).thenReturn(chromium);
        when(chromium.launchPersistentContext(eq(profile), any())).thenAnswer(call -> {
            var options = call.getArgument(1, BrowserType.LaunchPersistentContextOptions.class);
            assertTrue(options.args.contains("--hide-crash-restore-bubble"));
            var exitState = new ObjectMapper().readTree(preferences.toFile()).path("profile");
            assertEquals("Normal", exitState.path("exit_type").asText());
            assertTrue(exitState.path("exited_cleanly").asBoolean());
            return context;
        });
        Thread owner = manager.callOnPlaywright(Thread::currentThread);
        Map<String, Page> pages = new LinkedHashMap<>();
        for (String platform : PLATFORMS) {
            var page = mock(Page.class, RETURNS_DEEP_STUBS);
            when(page.url()).thenReturn("about:blank");
            doAnswer(call -> {
                assertSame(owner, Thread.currentThread());
                return null;
            }).when(page).bringToFront();
            pages.put(platform, page);
        }
        when(context.newPage()).thenReturn(pages.get("boss"), pages.get("liepin"), pages.get("51job"), pages.get("zhilian"));
        var stub = manager.callOnPlaywright(() -> mockDriver(driver));
        try (var callers = Executors.newFixedThreadPool(PLATFORMS.size())) {
            var http = loginHttp(manager, mock(BossJobService.class));
            var start = new CountDownLatch(1);
            var requests = PLATFORMS.stream().map(platform -> callers.submit(() -> {
                start.await();
                http.perform(post("/api/" + platform + "/login"))
                        .andExpect(status().isOk())
                        .andExpect(jsonPath("$.isLoggedIn").doesNotExist());
                return null;
            })).toList();
            start.countDown();
            for (var request : requests) request.get(5, TimeUnit.SECONDS);
        } finally {
            var executor = manager.getPlaywrightExecutor();
            try {
                executor.submit(stub::close).get(1, TimeUnit.SECONDS);
            } finally {
                executor.shutdownNow();
            }
        }

        verify(chromium).launchPersistentContext(eq(profile), any());
        Map<String, String> urls = Map.of(
                "boss", "https://www.zhipin.com/web/user/?ka=header-login",
                "liepin", "https://www.liepin.com/login",
                "51job", "https://login.51job.com/login.php",
                "zhilian", "https://passport.zhaopin.com/login");
        for (String platform : PLATFORMS) {
            var page = pages.get(platform);
            var order = inOrder(page);
            order.verify(page).navigate(eq(urls.get(platform)), any(Page.NavigateOptions.class));
            order.verify(page).bringToFront();
        }
        verify(pages.get("zhilian"), never()).waitForURL(anyString(), any());
    }

    @Test
    void bossScanConflictAndNavigationFailureKeepDistinctResponses() throws Exception {
        var jobs = mock(BossJobService.class);
        when(jobs.isRunning()).thenReturn(true, false);
        var manager = managerWithTempProfile();
        var page = mock(Page.class);
        ReflectionTestUtils.setField(manager, "playwright", mock(Playwright.class));
        ReflectionTestUtils.setField(manager, "context", mock(BrowserContext.class));
        ReflectionTestUtils.setField(manager, "bossPage", page);
        var unavailable = mock(Response.class);
        when(unavailable.status()).thenReturn(503);
        when(page.navigate(anyString(), any(Page.NavigateOptions.class))).thenReturn(unavailable);
        var http = loginHttp(manager, jobs);

        try {
            http.perform(post("/api/boss/login"))
                    .andExpect(status().isConflict())
                    .andExpect(jsonPath("$.message").value("请先停止扫描再打开登录页"))
                    .andExpect(jsonPath("$.reason").doesNotExist());
            verifyNoInteractions(page);
            http.perform(post("/api/boss/login"))
                    .andExpect(status().isInternalServerError())
                    .andExpect(jsonPath("$.reason").doesNotExist());
            verify(page, never()).bringToFront();
        } finally {
            manager.getPlaywrightExecutor().shutdownNow();
        }
    }

    @Test
    void liepinExposesAnExplicitLoginEndpoint() throws Exception {
        var manager = mock(PlaywrightManager.class);
        var controller = new LiepinController();
        ReflectionTestUtils.setField(controller, "playwrightManager", manager);
        var http = MockMvcBuilders.standaloneSetup(controller).build();

        http.perform(post("/api/liepin/login"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.isLoggedIn").doesNotExist());
    }

    private PlaywrightManager managerWithTempProfile() {
        return new PlaywrightManager() {
            @Override public Path profileDirectory() { return profile; }
        };
    }

    private static MockedStatic<Playwright> mockDriver(Playwright driver) {
        var stub = mockStatic(Playwright.class);
        stub.when(Playwright::create).thenReturn(driver);
        stub.when(() -> Playwright.create(any(Playwright.CreateOptions.class))).thenReturn(driver);
        return stub;
    }

    @Test
    void job51PreparesTheBrowserBeforeOpeningLogin() throws Exception {
        var manager = mock(PlaywrightManager.class);
        doAnswer(call -> {
            call.<Runnable>getArgument(0).run();
            return null;
        }).when(manager).runOnPlaywright(any(Runnable.class));
        var http = MockMvcBuilders.standaloneSetup(new JobController(null, null, manager, null)).build();

        http.perform(post("/api/51job/login"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.isLoggedIn").doesNotExist());

        var order = inOrder(manager);
        order.verify(manager).runOnPlaywright(any(Runnable.class));
        order.verify(manager).ensureReady();
        order.verify(manager).trigger51jobLogin();
    }

    private MockMvc loginHttp(PlaywrightManager manager, BossJobService jobs) {
        var liepin = new LiepinController();
        var zhilian = new ZhilianController();
        ReflectionTestUtils.setField(liepin, "playwrightManager", manager);
        ReflectionTestUtils.setField(zhilian, "playwrightManager", manager);
        return MockMvcBuilders.standaloneSetup(liepin, zhilian,
                new JobController(null, null, manager, null), new BossController(jobs, manager, null)).build();
    }
}
