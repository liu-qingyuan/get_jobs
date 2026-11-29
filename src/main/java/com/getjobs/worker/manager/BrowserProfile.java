package com.getjobs.worker.manager;

import com.microsoft.playwright.BrowserContext;
import com.microsoft.playwright.PlaywrightException;

import java.io.IOException;
import java.net.InetAddress;
import java.nio.channels.FileChannel;
import java.nio.channels.FileLock;
import java.nio.channels.OverlappingFileLockException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.Locale;
import java.util.regex.Pattern;
import java.util.concurrent.Callable;

final class BrowserProfile {
    private static final String CHROME_LOCK = "SingletonLock";
    private static final String NATIVE_LOCK = System.getProperty("os.name").toLowerCase(Locale.ROOT).startsWith("windows")
            ? "lockfile" : CHROME_LOCK;
    private static final Pattern CHROME_LOCK_COLLISION =
            Pattern.compile("failed to create [^\\r\\n]*singletonlock: file exists");

    private BrowserProfile() {}

    static BrowserContext launch(Path directory, Callable<BrowserContext> startChrome) throws Exception {
        checkAvailable(directory);
        Files.createDirectories(directory);
        // Serialize workbench launches until Chromium takes ownership with its own profile lock.
        try (FileChannel channel = FileChannel.open(directory.resolve(".getjobs-launch.lock"),
                StandardOpenOption.CREATE, StandardOpenOption.WRITE);
             FileLock launchLock = tryLock(channel)) {
            if (launchLock == null) {
                throw new ProfileInUseException(liveOwnerPid(directory));
            }
            return startChrome.call();
        } catch (PlaywrightException failure) {
            String message = String.valueOf(failure.getMessage()).toLowerCase(Locale.ROOT);
            if (CHROME_LOCK_COLLISION.matcher(message).find()
                    || message.contains("the profile appears to be in use by another")
                    || message.contains("opening in existing browser session")
                    || (message.contains("lock file can not be created")
                        && message.contains("file because it is being used by another process"))) {
                throw new ProfileInUseException(liveOwnerPid(directory));
            }
            throw failure;
        }
    }

    static void checkAvailable(Path directory) throws IOException {
        BasicFileAttributes lock;
        try {
            lock = lockAttributes(directory.resolve(NATIVE_LOCK));
        } catch (NoSuchFileException absent) {
            return;
        }
        Long pid = localOwnerPid(directory);
        if (pid != null) {
            try {
                var owner = ProcessHandle.of(pid).filter(ProcessHandle::isAlive);
                if (owner.isEmpty()) {
                    // Chrome can reclaim a stale SingletonLock during startup.
                    return;
                }
                var started = owner.get().info().startInstant();
                if (started.isEmpty()) {
                    pid = null;
                } else if (started.get().isAfter(lock.lastModifiedTime().toInstant())) {
                    // A process that started after the lock was written cannot be its owner.
                    return;
                }
            } catch (SecurityException unreadable) {
                pid = null;
            }
        }
        throw new ProfileInUseException(pid);
    }

    private static FileLock tryLock(FileChannel channel) throws IOException {
        try {
            return channel.tryLock();
        } catch (OverlappingFileLockException occupied) {
            return null;
        }
    }

    private static Long liveOwnerPid(Path directory) {
        Long pid = localOwnerPid(directory);
        if (pid == null) return null;
        try {
            var lock = lockAttributes(directory.resolve(CHROME_LOCK));
            return ProcessHandle.of(pid).filter(ProcessHandle::isAlive)
                    .filter(process -> startedBeforeLock(process, lock)).isPresent() ? pid : null;
        } catch (IOException | SecurityException unreadable) {
            return null;
        }
    }

    private static boolean startedBeforeLock(ProcessHandle owner, BasicFileAttributes lock) {
        return owner.info().startInstant().filter(start -> !start.isAfter(lock.lastModifiedTime().toInstant())).isPresent();
    }

    private static BasicFileAttributes lockAttributes(Path lock) throws IOException {
        return Files.readAttributes(lock, BasicFileAttributes.class, LinkOption.NOFOLLOW_LINKS);
    }

    private static Long localOwnerPid(Path directory) {
        try {
            String owner = Files.readSymbolicLink(directory.resolve(CHROME_LOCK)).toString();
            int separator = owner.lastIndexOf('-');
            if (separator <= 0 || !owner.substring(0, separator).equalsIgnoreCase(InetAddress.getLocalHost().getHostName())) {
                return null;
            }
            long pid = Integer.parseInt(owner.substring(separator + 1));
            return pid > 0 ? pid : null;
        } catch (IOException | IllegalArgumentException | SecurityException unreadable) {
            return null;
        }
    }
}
