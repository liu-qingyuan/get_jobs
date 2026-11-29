package com.getjobs.worker.manager;

public final class ProfileInUseException extends RuntimeException {
    private final Long ownerPid;

    ProfileInUseException(Long ownerPid) {
        super("浏览器 profile 已被占用，请关闭占用该目录的实例后重试。");
        this.ownerPid = ownerPid;
    }

    public Long ownerPid() {
        return ownerPid;
    }
}
