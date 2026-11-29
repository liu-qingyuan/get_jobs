package com.getjobs.worker.manager;

import com.getjobs.application.service.CookieService;
import com.microsoft.playwright.BrowserContext;
import com.microsoft.playwright.Locator;
import com.microsoft.playwright.Page;
import com.microsoft.playwright.Playwright;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.mockito.Mockito.*;

class PlaywrightLoginStateTest {
    @Test
    void onlyTheObserverPublishesVerifiedAccountState() {
        var manager = new PlaywrightManager();
        var page = mock(Page.class, RETURNS_DEEP_STUBS);
        when(page.url()).thenReturn("https://www.liepin.com/login");
        var account = mock(Locator.class);
        var accounts = mock(Locator.class);
        when(page.locator("#header-quick-menu-user-info, .header-quick-menu-user-photo")
                .filter(any(Locator.FilterOptions.class))).thenReturn(accounts);
        when(accounts.first()).thenReturn(account);
        ReflectionTestUtils.setField(manager, "playwright", mock(Playwright.class));
        ReflectionTestUtils.setField(manager, "context", mock(BrowserContext.class));
        ReflectionTestUtils.setField(manager, "liepinPage", page);
        ReflectionTestUtils.setField(manager, "cookieService", mock(CookieService.class));
        List<PlaywrightManager.LoginStatusChange> changes = new ArrayList<>();
        manager.addLoginStatusListener(changes::add);
        try {
            manager.runOnPlaywright(manager::triggerLiepinLogin);
            assertFalse(manager.isLoggedIn("liepin"));
            assertEquals(List.of(), changes);

            when(page.url()).thenReturn("https://www.liepin.com/");
            when(account.isVisible(any(Locator.IsVisibleOptions.class))).thenReturn(true);
            manager.scheduledLoginCheck();
            manager.runOnPlaywright(() -> {});

            when(page.url()).thenReturn("https://www.liepin.com/login");
            manager.scheduledLoginCheck();
            manager.runOnPlaywright(() -> {});

            assertEquals(List.of("liepin:true", "liepin:false"), changes.stream()
                    .map(change -> change.platform() + ":" + change.isLoggedIn()).toList());
        } finally {
            manager.getPlaywrightExecutor().shutdownNow();
        }
    }

    @Test
    void blankTabsCannotBecomeLoggedInWhenTheLoginButtonIsAbsent() {
        var manager = new PlaywrightManager();
        var page = mock(Page.class, RETURNS_DEEP_STUBS);
        when(page.url()).thenReturn("about:blank");
        ReflectionTestUtils.setField(manager, "playwright", mock(Playwright.class));
        ReflectionTestUtils.setField(manager, "context", mock(BrowserContext.class));
        ReflectionTestUtils.setField(manager, "liepinPage", page);
        ReflectionTestUtils.setField(manager, "job51Page", page);
        ReflectionTestUtils.setField(manager, "zhilianPage", page);
        try {
            manager.scheduledLoginCheck();
            manager.runOnPlaywright(() -> {});

            for (String platform : new String[]{"liepin", "51job", "zhilian"}) {
                assertFalse(manager.isLoggedIn(platform), platform);
            }
        } finally {
            manager.getPlaywrightExecutor().shutdownNow();
        }
    }
}
