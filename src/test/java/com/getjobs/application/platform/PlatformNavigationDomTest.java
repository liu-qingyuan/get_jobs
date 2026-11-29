package com.getjobs.application.platform;

import com.microsoft.playwright.Browser;
import com.microsoft.playwright.BrowserType;
import com.microsoft.playwright.Page;
import com.microsoft.playwright.Playwright;
import com.microsoft.playwright.Response;
import com.microsoft.playwright.Route;
import com.microsoft.playwright.options.ServiceWorkerPolicy;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

import static com.microsoft.playwright.assertions.PlaywrightAssertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 静态导出与合成 API 由 Playwright 提供，浏览器无需连接本机服务。 */
@EnabledIfEnvironmentVariable(named = "PLATFORM_NAV_DOM_TEST", matches = "true")
class PlatformNavigationDomTest {
    private static final Path OUT = Path.of("front", "out").toAbsolutePath().normalize();
    private static final String ORIGIN = "http://127.0.0.1";
    private static final String STATE = "/api/workbench/state?refreshMatching=false";
    private static final String REVIEW = "/api/workbench/review-cards";
    private static final List<String> PLATFORM_PATHS = List.of("/boss", "/liepin", "/51job", "/zhilian", "/offertoday", "/jobsdb");
    private static final List<String> PLATFORM_IDS = List.of("boss", "liepin", "job51", "zhilian", "offertoday", "jobsdb");
    private static final Set<String> BOOTSTRAP_READS = Set.of("/api/health", "/api/boss/config",
            "/api/boss/config/resume-image", "/api/liepin/config", "/api/51job/config",
            "/api/zhilian/config", "/api/workbench/jobsdb/login");

    @Test
    @Timeout(90)
    void staticFallbackLinksAndReviewStayLocalAndReadOnly() {
        assertTrue(Files.isDirectory(OUT), "请先构建前端静态导出：cd front && npm run build");
        var options = new BrowserType.LaunchOptions().setHeadless(true);
        String executable = System.getenv("PLAYWRIGHT_CHROMIUM_EXECUTABLE");
        if (executable != null) options.setExecutablePath(Path.of(executable));
        if ("true".equals(System.getenv("PLAYWRIGHT_SINGLE_PROCESS"))) {
            options.setArgs(List.of("--single-process", "--in-process-gpu"));
        }
        try (Playwright playwright = Playwright.create();
             Browser browser = playwright.chromium().launch(options);
             var context = browser.newContext(new Browser.NewContextOptions().setServiceWorkers(ServiceWorkerPolicy.BLOCK))) {
            List<String> stateReads = new ArrayList<>();
            List<String> reviewReads = new ArrayList<>();
            List<String> unexpected = new ArrayList<>();
            context.route("**/*", route -> {
                URI uri = URI.create(route.request().url());
                String method = route.request().method();
                String path = uri.getPath();
                if (!"http".equals(uri.getScheme()) || !"127.0.0.1".equals(uri.getAuthority())
                        || !Set.of("GET", "HEAD").contains(method)) {
                    unexpected.add(method + " " + uri);
                    route.abort();
                } else if ("/api/workbench/state".equals(path)) {
                    stateReads.add(uri.getRawPath() + "?" + uri.getRawQuery());
                    json(route, 503, "{\"error\":\"平台导航测试：API 未连接\"}");
                } else if (REVIEW.equals(path)) {
                    reviewReads.add(uri.getRawQuery());
                    json(route, 200, "{\"cards\":[]}");
                } else if ("/api/jobs/login-status/stream".equals(path)) {
                    route.fulfill(new Route.FulfillOptions().setContentType("text/event-stream")
                            .setBody("event: connected\ndata: {}\n\n"));
                } else if (BOOTSTRAP_READS.contains(path)) {
                    json(route, 503, "{}");
                } else if (path.startsWith("/api/") || path.startsWith("/actuator/")) {
                    unexpected.add(method + " " + uri);
                    route.abort();
                } else {
                    serveStatic(route, path);
                }
            });

            Page page = context.newPage();
            assertEquals(200, page.navigate(ORIGIN + "/platforms").status());
            var table = page.getByTestId("platform-navigation");
            assertThat(table).isVisible();
            assertThat(page.locator("p[role='alert']")).containsText("运行时状态未连接");
            assertEquals(List.of("Boss", "Liepin", "51job", "Zhilian", "OfferToday", "JobsDB", "公司官网"),
                    table.locator("tbody tr th[scope=row] > span:first-child").allTextContents());
            assertThat(page.locator("nav [data-sidebar-entry]")).hasCount(7);
            assertThat(page.locator("nav a[href='/platforms']")).hasCount(0);
            assertThat(page.locator("nav [aria-current='page']")).hasCount(0);
            assertEquals(List.of(STATE), stateReads);

            for (int i = 0; i < PLATFORM_PATHS.size(); i++) {
                String path = PLATFORM_PATHS.get(i);
                String id = PLATFORM_IDS.get(i);
                assertThat(table.locator("tr[data-platform-row=" + id + "] a[href='" + path + "']")).hasCount(1);
                assertThat(page.locator("nav [data-sidebar-entry=" + id + "]")).hasAttribute("href", path);
            }
            assertThat(table.locator("tr[data-platform-row=boss] a[href='/workbench']")).hasCount(1);

            for (int i = 0; i < PLATFORM_PATHS.size(); i++) {
                Response response = page.navigate(ORIGIN + PLATFORM_PATHS.get(i));
                assertEquals(200, response.status(), page.url());
                assertActive(page, PLATFORM_IDS.get(i));
            }

            for (String channel : List.of("OFFERTODAY", "JOBSDB")) {
                assertEquals(200, page.navigate(ORIGIN + "/workbench?channel=" + channel).status());
                assertThat(page.locator("#review-channel")).hasValue(channel);
                assertThat(page.locator("section[aria-label='岗位审核空态']")).isVisible();
                assertActive(page, "review");
            }

            assertEquals(List.of("channel=OFFERTODAY", "channel=JOBSDB"), reviewReads);
            assertEquals(List.of(STATE), stateReads, "平台配置和岗位审核期间 /state 请求应为零");
            assertTrue(unexpected.isEmpty(), unexpected.toString());
        }
    }

    private static void assertActive(Page page, String id) {
        var active = page.locator("nav [aria-current='page']");
        assertThat(active).hasCount(1);
        assertThat(active).hasAttribute("data-sidebar-entry", id);
    }

    private static void json(Route route, int status, String body) {
        route.fulfill(new Route.FulfillOptions().setStatus(status).setContentType("application/json").setBody(body));
    }

    private static void serveStatic(Route route, String path) {
        String name = path.equals("/") ? "index.html" : path.substring(1);
        Path file = OUT.resolve(name).normalize();
        if (!file.startsWith(OUT)) {
            route.abort();
            return;
        }
        if (!Files.isRegularFile(file) && !file.getFileName().toString().contains(".")) {
            file = file.resolveSibling(file.getFileName() + ".html");
        }
        if (Files.isRegularFile(file)) {
            route.fulfill(new Route.FulfillOptions().setPath(file));
        } else {
            route.fulfill(new Route.FulfillOptions().setStatus(404));
        }
    }
}
