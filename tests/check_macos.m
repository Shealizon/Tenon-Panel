// Exercise the menu delegate against a real bundled server without a window,
// browser or clipboard access. Pass the native executable and a temporary home.
#import "../scripts/desktop_macos.m"
#include <assert.h>

@interface Probe : TenonMenu
@property int opened, copied, errors;
@end
@implementation Probe
- (void)presentAddress:(BOOL)copy {
    if (copy) self.copied++;
    else self.opened++;
}
- (void)showError:(NSString *)message { self.errors++; }
@end

static void finish(Probe *probe) {
    NSDate *end = [NSDate dateWithTimeIntervalSinceNow:15];
    while (probe.starting && end.timeIntervalSinceNow > 0) {
        [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.02]];
    }
    assert(!probe.starting);
}

int main(int argc, char **argv) {
    @autoreleasepool {
        assert(argc == 3);
        NSNotification *quit = [NSNotification notificationWithName:NSApplicationWillTerminateNotification object:NSApp];
        NSString *exe = [NSString stringWithUTF8String:argv[1]];
        NSString *folder = [NSString stringWithUTF8String:argv[2]];
        NSArray *cmd = @[@"/usr/bin/env", @"-i", [@"HOME=" stringByAppendingString:folder],
                         @"PATH=/usr/bin:/bin", @"TENON_CODEX=/usr/bin/false",
                         exe, @"--no-browser", @"--json"];
        Probe *owner = [Probe new], *client = [Probe new];
        owner.command = client.command = cmd;
        [owner openPanel:nil];
        [owner applicationShouldHandleReopen:NSApp hasVisibleWindows:NO];
        finish(owner);
        assert(owner.opened == 1 && owner.address && owner.child.running);
        NSTask *child = owner.child;
        NSURL *url = owner.address;
        [owner applicationShouldHandleReopen:NSApp hasVisibleWindows:NO];
        [owner copyPanel:nil];
        assert(owner.opened == 2 && owner.copied == 1 && owner.child == child);

        // Reusing an existing CLI or desktop must not transfer ownership on quit.
        [client openPanel:nil];
        finish(client);
        assert(client.opened == 1 && [client.address isEqual:url] && !client.child);
        [client applicationWillTerminate:quit];
        assert(child.running);
        [owner applicationWillTerminate:quit];
        [child waitUntilExit];
        assert(owner.errors == 0 && client.errors == 0);

        // Reject a malformed announcement and allow a subsequent retry.
        owner.command = @[@"/bin/echo", @"{\"running\":true,\"reused\":true,\"url\":\"https://example.org/\"}"];
        [owner openPanel:nil];
        finish(owner);
        assert(!owner.address && !owner.child && owner.errors == 1);
        owner.command = cmd;
        [owner openPanel:nil];
        finish(owner);
        assert(owner.opened == 3 && owner.child.running && owner.errors == 1);
        child = owner.child;
        [owner applicationWillTerminate:quit];
        [child waitUntilExit];
        puts("Native menu, reopen, copy, reuse, quit and retry passed.");
    }
    return 0;
}
