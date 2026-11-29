package com.getjobs.application.controller;

import com.getjobs.worker.manager.PlaywrightManager;
import com.getjobs.worker.manager.ProfileInUseException;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ResponseEntity;

import java.util.LinkedHashMap;
import java.util.Map;

@Slf4j
final class PlatformLogin {
    private PlatformLogin() {}

    static ResponseEntity<Map<String, Object>> open(PlaywrightManager browser, Runnable openPage) {
        try {
            browser.runOnPlaywright(() -> {
                browser.ensureReady();
                openPage.run();
            });
            return ResponseEntity.ok(Map.of("success", true, "message", "登录入口已就绪，请在浏览器中确认登录。"));
        } catch (ProfileInUseException e) {
            Map<String, Object> conflict = new LinkedHashMap<>();
            conflict.put("success", false);
            conflict.put("reason", "PROFILE_IN_USE");
            conflict.put("message", e.getMessage());
            if (e.ownerPid() != null) conflict.put("ownerPid", e.ownerPid());
            return ResponseEntity.status(409).body(conflict);
        } catch (RuntimeException e) {
            log.error("打开平台登录入口失败", e);
            return ResponseEntity.internalServerError().body(Map.of("success", false,
                    "message", "打开登录入口失败，请检查浏览器和后端日志后重试。"));
        }
    }
}
