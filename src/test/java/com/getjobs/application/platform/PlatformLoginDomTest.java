package com.getjobs.application.platform;

import com.microsoft.playwright.*;
import com.microsoft.playwright.options.AriaRole;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

import static com.microsoft.playwright.assertions.PlaywrightAssertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

@EnabledIfEnvironmentVariable(named = "PLATFORM_NAV_DOM_TEST", matches = "true")
class PlatformLoginDomTest {
    private static final Path OUT = Path.of("front", "out").toAbsolutePath().normalize();
    private static final String ORIGIN = "http://127.0.0.1";

    @Test
    @Timeout(60)
    void loginFeedbackAndConnectionStateComeFromTheirOwnResponses() {
        assertTrue(Files.isDirectory(OUT), "缺少前端静态导出");
        try (Playwright playwright = Playwright.create();
             Browser browser = playwright.chromium().launch(new BrowserType.LaunchOptions().setHeadless(true))) {
            for (String platform : List.of("liepin", "51job", "zhilian", "boss")) {
                try (BrowserContext context = browser.newContext()) {
                    checkPlatform(context, platform);
                }
            }
        }
    }

    private void checkPlatform(BrowserContext context, String platform) {
        List<String> posts = new ArrayList<>();
        List<String> external = new ArrayList<>();
        context.route("**/*", route -> {
            URI uri = URI.create(route.request().url());
            String path = uri.getPath();
            if (!"127.0.0.1".equals(uri.getHost())) {
                external.add(uri.toString());
                route.abort();
            } else if (path.equals("/api/" + platform + "/login") && route.request().method().equals("POST")) {
                posts.add(path);
                switch (posts.size()) {
                    case 1 -> json(route, 409, "{\"success\":false,\"reason\":\"PROFILE_IN_USE\",\"message\":\"浏览器 profile 已被占用\"}");
                    case 2 -> json(route, 409, "{\"success\":false,\"reason\":\"PROFILE_IN_USE\",\"message\":\"浏览器 profile 已被占用\",\"ownerPid\":12345}");
                    default -> json(route, 200, "{\"success\":true,\"message\":\"登录入口已就绪\"}");
                }
            } else if (path.startsWith("/api/")) {
                json(route, 503, "{}");
            } else {
                Path file = OUT.resolve(path.equals("/" + platform) ? platform + ".html" : path.substring(1)).normalize();
                if (file.startsWith(OUT) && Files.isRegularFile(file)) {
                    route.fulfill(new Route.FulfillOptions().setPath(file));
                } else {
                    route.fulfill(new Route.FulfillOptions().setStatus(404));
                }
            }
        });
        context.addInitScript("""
                window.EventSource = class extends EventTarget {
                    constructor() {
                        super();
                        setTimeout(() => this.dispatchEvent(new MessageEvent('connected', { data: '{}' })), 0);
                        window.observeLogin = status => this.dispatchEvent(new MessageEvent('login-status', {
                            data: JSON.stringify(status)
                        }));
                    }
                    close() {}
                };
                """);
        Page page = context.newPage();
        page.onDialog(Dialog::accept);
        page.navigate(ORIGIN + "/" + platform);
        page.waitForFunction("typeof window.observeLogin === 'function'");

        var login = page.getByRole(AriaRole.BUTTON, new Page.GetByRoleOptions()
                .setName(Pattern.compile("打开.*登录浏览器")));
        assertThat(login).isEnabled();
        assertTrue(posts.isEmpty(), platform);
        login.click();
        assertThat(page.getByRole(AriaRole.ALERT).filter(new Locator.FilterOptions().setHasText("所有者未知"))).isVisible();
        login.click();
        assertThat(page.getByRole(AriaRole.ALERT).filter(new Locator.FilterOptions().setHasText("PID 12345"))).isVisible();
        login.click();
        assertThat(page.getByText("登录入口已就绪")).isVisible();
        assertThat(page.getByText("待登录", new Page.GetByTextOptions().setExact(true))).isVisible();
        assertThat(page.getByText("已连接", new Page.GetByTextOptions().setExact(true))).hasCount(0);

        page.evaluate("platform => window.observeLogin({ platform, isLoggedIn: true })", platform);
        assertThat(page.getByText("已连接", new Page.GetByTextOptions().setExact(true))).isVisible();
        assertThat(login).hasCount(0);
        page.evaluate("platform => window.observeLogin({ platform, isLoggedIn: false })", platform);
        assertThat(login).isEnabled();
        assertThat(page.getByText("待登录", new Page.GetByTextOptions().setExact(true))).isVisible();
        assertEquals(3, posts.size(), platform);
        assertTrue(external.isEmpty(), external.toString());
    }

    private static void json(Route route, int status, String body) {
        route.fulfill(new Route.FulfillOptions().setStatus(status).setContentType("application/json").setBody(body));
    }
}
