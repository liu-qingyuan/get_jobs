package com.getjobs.application.workbench;

import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.*;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import java.nio.charset.StandardCharsets;
import java.util.Map;

@RestController
@RequestMapping("/api/workbench")
public class WorkbenchController {
    private final WorkbenchService service;
    private final WorkbenchRunner runner;
    public WorkbenchController(WorkbenchService service, WorkbenchRunner runner) { this.service = service; this.runner = runner; }

    @GetMapping("/state")
    public ObjectNode state(@RequestParam(name = "refreshMatching", defaultValue = "true") String refreshMatching) {
        ObjectNode state;
        if ("false".equals(refreshMatching)) {
            state = service.readState();
        } else {
            runner.refreshMatching();
            state = service.state();
        }
        state.set("runtime", runner.runtime());
        return state;
    }
    /** One intent advances all stages; resumes only known-unsent checkpoints after revalidation. */
    @PostMapping("/cycles") public ObjectNode startCycle(@RequestBody ObjectNode input) { return runner.startCycle(input, null); }
    @PostMapping("/cycles/{id}/resume") public ObjectNode resumeCycle(@PathVariable String id, @RequestBody ObjectNode input) { return runner.startCycle(input, id); }
    @GetMapping("/candidates") public ObjectNode candidates() { runner.refreshMatching(); return service.candidates.workspace(); }
    /** Read-only review cards; unlike /state it never refreshes matching or starts an executor. */
    @GetMapping("/review-cards") public ObjectNode reviewCards(@RequestParam(required=false) String channel) {
        return service.candidates.reviewCards(channel);
    }
    @PostMapping("/candidates/match") public ObjectNode matchCandidates(@RequestBody ObjectNode input) { return runner.matchCandidates(input); }
    @PostMapping("/candidates/prepare") public ObjectNode prepareCandidates(@RequestBody ObjectNode input) { return runner.prepareCandidates(input); }
    @GetMapping("/preparations") public ObjectNode preparations() { return service.preparation.workspace(); }
    /** A fresh eligibility check only: no grant, budget consumption, claim, runner start or delivery assertion. */
    @PostMapping("/preparations/{id}/check") public ObjectNode checkPreparation(@PathVariable String id, @RequestBody ObjectNode input) { return service.preparation.check(id, input); }
    @GetMapping("/candidates/gaps") public ObjectNode candidateGaps() { runner.refreshMatching(); return service.matching.gaps(); }
    @PostMapping("/candidates/discover") public ObjectNode discoverCandidates(@RequestBody ObjectNode input) { return runner.discoverCandidates(input); }
    @PostMapping("/projects/{id}/start") public ObjectNode startProject(@PathVariable String id, @RequestBody ObjectNode input) { return runner.startProject(id, input); }
    @PostMapping("/projects/{id}/stop") public ObjectNode stopProject(@PathVariable String id) { return service.projects.stop(id); }
    @PostMapping("/projects/{id}/verify") public ObjectNode verifyProject(@PathVariable String id, @RequestBody ObjectNode input) { return runner.verifyProject(id, input); }
    @GetMapping("/projects") public ObjectNode projects() { return service.projects.workspace(); }
    @PostMapping("/projects") public ObjectNode proposeProject(@RequestBody ObjectNode input) { return service.projects.propose(input); }
    @GetMapping("/scope") public ObjectNode scope() { return service.scope.workspace(); }
    @PostMapping("/scope") public ObjectNode saveScope(@RequestBody ObjectNode input) { return service.scope.save(input); }
    @PostMapping("/scope/{version}/{operation:pause|resume|revoke}") public ObjectNode changeScope(@PathVariable int version, @PathVariable String operation) { return service.scope.change(version, operation); }
    @PostMapping("/scope/authorizations/{id}/result") public ObjectNode scopeResult(@PathVariable String id, @RequestBody ObjectNode input) { return service.scope.result(id, input); }
    @PostMapping("/scope/preview") public ObjectNode previewScope(@RequestBody ObjectNode input) { return service.scope.preview(input); }
    @PostMapping("/scope/authorize") public ObjectNode authorizeScope(@RequestBody ObjectNode input) { return service.scope.authorize(input); }
    @PostMapping("/scope/authorizations/{id}/consume") public ObjectNode consumeScope(@PathVariable String id) { return service.scope.consume(id); }
    @PostMapping("/baseline/review") public ObjectNode reviewMaterials(@RequestBody ObjectNode input) { return runner.reviewMaterials(input); }
    @PostMapping("/baseline/reviews/{id}/confirm") public ObjectNode confirmBaseline(@PathVariable String id, @RequestBody ObjectNode input) { return service.materials.confirm(id, input); }
    @GetMapping("/baseline") public ObjectNode baseline(@RequestParam String region, @RequestParam String language,
            @RequestParam(defaultValue="") String site) { return service.materials.baseline(region, language, site); }
    @PostMapping("/facts") public ObjectNode fact(@RequestBody ObjectNode input) { return service.saveFact(input); }
    @GetMapping("/facts/{id}/history") public ObjectNode factHistory(@PathVariable String id) { return service.factHistory(id); }
    @DeleteMapping("/facts/{id}") public Map<String, Boolean> delete(@PathVariable String id) { service.deleteFact(id); return Map.of("deleted", true); }
    @PostMapping("/import/preview") public ObjectNode preview() { return service.importPreview(); }
    @PostMapping("/offertoday/connect") public ObjectNode connectOfferToday() { return runner.connectOfferToday(); }
    @PostMapping("/offertoday/discover") public ObjectNode discoverOfferToday() { return runner.discoverOfferToday(); }
    @GetMapping("/jobsdb/login") public ObjectNode jobsDbLoginStatus() { return runner.jobsDbLoginStatus(); }
    @PostMapping("/jobsdb/login") @ResponseStatus(HttpStatus.ACCEPTED)
    public ObjectNode jobsDbLogin() { return runner.startJobsDbLogin(); }
    @PostMapping("/jobsdb/apply") public ObjectNode applyJobsDbSingle(@RequestBody ObjectNode input) { return runner.applyJobsDbSingle(input); }
    @PostMapping(value="/resumes", consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
    public ObjectNode resume(@RequestParam Map<String,String> fields, @RequestParam(required=false) MultipartFile file) throws Exception {
        var input = service.json.createObjectNode(); fields.forEach(input::put);
        return service.saveResume(input, file == null ? null : file.getBytes(), file == null ? null : file.getOriginalFilename());
    }
    @PostMapping("/resumes/{id}/approve") public ObjectNode approveResume(@PathVariable String id) { return service.approveResume(id); }
    @GetMapping("/resumes/{id}/file") public ResponseEntity<FileSystemResource> download(@PathVariable String id) {
        var path = service.resumeFile(id);
        String extension = path.getFileName().toString().substring(path.getFileName().toString().lastIndexOf('.'));
        return ResponseEntity.ok().header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment()
                .filename("resume-" + id + extension, StandardCharsets.UTF_8).build().toString())
                .contentType(MediaType.APPLICATION_OCTET_STREAM).body(new FileSystemResource(path));
    }
    /** Drafts from frozen JD/facts/resume only; never claims or sends. */
    @PostMapping("/boss/draft") public ObjectNode draftBossMessage(@RequestBody ObjectNode input) { return service.draftBossMessage(input); }
    /** Freezes the complete operator-reviewed body for this exact Boss target. */
    @PostMapping("/boss/approve-message") public ObjectNode approveBossMessage(@RequestBody ObjectNode input) { return service.approveBossMessage(input); }
    @PostMapping("/tasks") public ObjectNode task(@RequestBody ObjectNode input) { return service.createTask(input); }
    @PostMapping("/tasks/{id}/approve") public ObjectNode approveTask(@PathVariable String id) { return service.approveTask(id); }
    @PostMapping("/tasks/{id}/start") public ObjectNode start(@PathVariable String id) { return runner.start(id); }
    @PostMapping("/tasks/{id}/check-status") public ObjectNode checkStatus(@PathVariable String id) { return runner.checkStatus(id); }
    @GetMapping("/tasks/{id}/context") public ObjectNode context(@PathVariable String id) { return service.context(id); }
    @PostMapping("/tasks/{id}/events") public ObjectNode event(@PathVariable String id, @RequestBody ObjectNode input) { return service.recordEvent(id, input); }
    @PostMapping("/tasks/{id}/agent-event") public ObjectNode agentEvent(@PathVariable String id, @RequestBody ObjectNode input,
            @RequestHeader(value="Authorization",required=false) String authorization) {
        String token = authorization != null && authorization.startsWith("Bearer ") ? authorization.substring(7) : null;
        return service.agentEvent(id, input, token);
    }
    @ExceptionHandler(WorkbenchException.class) public ResponseEntity<?> known(WorkbenchException e) {
        return ResponseEntity.status(e.status).body(e.detail == null ? Map.of("error", e.getMessage()) : e.detail.deepCopy().put("error", e.getMessage()));
    }
    @ExceptionHandler({HttpMessageNotReadableException.class, IllegalArgumentException.class, MaxUploadSizeExceededException.class,
            org.springframework.web.bind.MissingServletRequestParameterException.class})
    public ResponseEntity<Map<String,String>> invalid(Exception e) { return ResponseEntity.badRequest().body(Map.of("error", "请求格式或附件大小无效")); }
    @ExceptionHandler(Exception.class) public ResponseEntity<Map<String,String>> unavailable(Exception e) {
        return ResponseEntity.status(503).body(Map.of("error", "工作台暂不可用，请检查本机存储或执行器；未确认的结果不会记为成功"));
    }
}
