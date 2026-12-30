// Finder owns this AppKit process. Only the Python child serves HTTP.
#import <Cocoa/Cocoa.h>
#include <poll.h>

static NSString *label(NSString *en, NSString *zh) {
    return [NSLocale.preferredLanguages.firstObject hasPrefix:@"zh"] ? zh : en;
}

// A template version of web/mark.svg follows the system menu bar appearance.
static NSImage *menuIcon(void) {
    NSImage *icon = [NSImage imageWithSize:NSMakeSize(18, 18) flipped:YES
                           drawingHandler:^BOOL(NSRect rect) {
        NSPoint cap[] = {{1.5,8.3}, {1.5,5}, {9,1.25}, {16.5,5}, {16.5,8.3}, {9,4.55}};
        NSPoint post[] = {{6.2,9.1}, {9,7.65}, {11.8,9.1}, {11.8,15.3}, {9,16.75}, {6.2,15.3}};
        NSBezierPath *path = [NSBezierPath bezierPath];
        [path moveToPoint:cap[0]];
        [path appendBezierPathWithPoints:cap + 1 count:5];
        [path closePath];
        [path moveToPoint:post[0]];
        [path appendBezierPathWithPoints:post + 1 count:5];
        [path closePath];
        [path moveToPoint:NSMakePoint(6.5, 9.3)];
        [path lineToPoint:NSMakePoint(9, 10.6)];
        [path lineToPoint:NSMakePoint(11.5, 9.3)];
        [path moveToPoint:NSMakePoint(9, 10.6)];
        [path lineToPoint:NSMakePoint(9, 16.35)];
        path.lineWidth = 1.45;
        path.lineJoinStyle = NSLineJoinStyleRound;
        [NSColor.blackColor setStroke];
        [path stroke];
        return YES;
    }];
    icon.template = YES;
    return icon;
}

// Read one bounded startup message off the main thread. The owner keeps stdout
// open for the lifetime of the server, while a client reusing a server exits.
static NSDictionary *startupMessage(NSFileHandle *output) {
    struct pollfd pipe = {.fd = output.fileDescriptor, .events = POLLIN};
    char line[4096];
    size_t used = 0;
    while (used < sizeof(line) && poll(&pipe, 1, 30000) > 0) {
        ssize_t n = read(pipe.fd, line + used, sizeof(line) - used);
        if (n <= 0) break;
        used += n;
        char *end = memchr(line, '\n', used);
        if (end) {
            NSData *data = [NSData dataWithBytes:line length:end - line];
            id info = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
            return [info isKindOfClass:NSDictionary.class] ? info : nil;
        }
    }
    return nil;
}

static NSURL *panelURL(NSDictionary *info) {
    if (![info[@"running"] isEqual:@YES] || ![info[@"url"] isKindOfClass:NSString.class]) return nil;
    NSURL *url = [NSURL URLWithString:info[@"url"]];
    NSInteger port = url.port.integerValue;
    if (port < 1 || port > 65535) return nil;
    NSString *expected = [NSString stringWithFormat:@"http://127.0.0.1:%ld/", (long)port];
    return [expected isEqualToString:info[@"url"]] ? url : nil;
}

@interface TenonMenu : NSObject <NSApplicationDelegate>
@property(copy) NSArray<NSString *> *command;
@property(strong) NSTask *child;
@property(strong) NSURL *address;
@property BOOL starting;
@property(strong) NSStatusItem *item;
@property(strong) NSMenuItem *status, *open, *urlCopyItem;
@end

@implementation TenonMenu

- (void)showStatus:(NSString *)state {
    self.status.title = [NSString stringWithFormat:@"Tenon (%@)", state];
    self.item.button.toolTip = self.status.title;
    self.open.enabled = !self.starting;
    self.urlCopyItem.enabled = !self.starting && self.address != nil;
}

- (void)showError:(NSString *)message {
    NSAlert *alert = [NSAlert new];
    alert.messageText = message;
    alert.informativeText = self.address ? self.address.absoluteString :
        label(@"Choose Open Panel in the Tenon menu to retry.", @"在菜单栏的 Tenon 菜单中点按“打开面板”重试。");
    if (self.address) [alert addButtonWithTitle:label(@"Copy Address", @"复制地址")];
    [alert addButtonWithTitle:label(@"Close", @"关闭")];
    if ([alert runModal] == NSAlertFirstButtonReturn && self.address) [self presentAddress:YES];
}

- (void)presentAddress:(BOOL)copy {
    if (copy) {
        NSPasteboard *board = NSPasteboard.generalPasteboard;
        [board clearContents];
        [board setString:self.address.absoluteString forType:NSPasteboardTypeString];
    } else if (![NSWorkspace.sharedWorkspace openURL:self.address]) {
        [self showError:label(@"Couldn’t open the browser", @"无法打开浏览器")];
    }
}

- (void)ready:(NSDictionary *)info from:(NSTask *)task copy:(BOOL)copy {
    if (self.child != task) return;
    self.starting = NO;
    self.address = panelURL(info);
    BOOL reused = [info[@"reused"] isEqual:@YES];
    BOOL owned = task.running && [info[@"pid"] isEqual:@(task.processIdentifier)];
    if (!self.address || (!reused && !owned)) {
        self.address = nil;
        self.child = nil;
        if (task.running) [task terminate];
        [self showStatus:label(@"Unavailable", @"启动失败")];
        [self showError:label(@"Couldn’t start Tenon", @"无法启动 Tenon")];
        return;
    }
    // A reused panel belongs to another launcher. Never terminate its PID.
    if (reused) self.child = nil;
    [self showStatus:[NSString stringWithFormat:@"127.0.0.1:%@", self.address.port]];
    [self presentAddress:copy];
}

- (void)requestAddress:(BOOL)copy {
    if (self.starting) return;
    if (self.address && self.child.running) {
        [self presentAddress:copy];
        return;
    }
    // Revalidate a borrowed address each time, in case the CLI has since quit.
    self.starting = YES;
    self.address = nil;
    [self showStatus:label(@"Starting…", @"正在启动…")];
    NSTask *task = [NSTask new];
    self.child = task;
    task.executableURL = [NSURL fileURLWithPath:self.command.firstObject];
    task.arguments = [self.command subarrayWithRange:NSMakeRange(1, self.command.count - 1)];
    task.standardInput = NSFileHandle.fileHandleWithNullDevice;
    NSPipe *pipe = NSPipe.pipe;
    task.standardOutput = pipe;
    __weak TenonMenu *owner = self;
    task.terminationHandler = ^(NSTask *finished) {
        dispatch_async(dispatch_get_main_queue(), ^{
            TenonMenu *app = owner;
            if (app.child != finished || app.starting) return;
            app.child = nil;
            app.address = nil;
            [app showStatus:label(@"Stopped", @"已停止")];
        });
    };
    if (![task launchAndReturnError:nil]) {
        [self ready:nil from:task copy:copy];
        return;
    }
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        NSDictionary *info = startupMessage(pipe.fileHandleForReading);
        dispatch_async(dispatch_get_main_queue(), ^{
            [owner ready:info from:task copy:copy];
        });
    });
}

- (void)openPanel:(id)sender { [self requestAddress:NO]; }
- (void)copyPanel:(id)sender { [self requestAddress:YES]; }

- (void)applicationDidFinishLaunching:(NSNotification *)notification {
    self.item = [NSStatusBar.systemStatusBar statusItemWithLength:NSSquareStatusItemLength];
    self.item.button.image = menuIcon();
    [self.item.button setAccessibilityLabel:@"Tenon"];
    NSMenu *menu = [[NSMenu alloc] initWithTitle:@"Tenon"];
    menu.autoenablesItems = NO;
    self.status = [menu addItemWithTitle:@"Tenon" action:nil keyEquivalent:@""];
    self.status.enabled = NO;
    [menu addItem:NSMenuItem.separatorItem];
    self.open = [menu addItemWithTitle:label(@"Open Panel", @"打开面板") action:@selector(openPanel:) keyEquivalent:@"o"];
    self.open.target = self;
    self.urlCopyItem = [menu addItemWithTitle:label(@"Copy Address", @"复制地址") action:@selector(copyPanel:) keyEquivalent:@"c"];
    self.urlCopyItem.target = self;
    [menu addItem:NSMenuItem.separatorItem];
    [menu addItemWithTitle:label(@"Quit Tenon", @"退出 Tenon") action:@selector(terminate:) keyEquivalent:@"q"].target = NSApp;
    self.item.menu = menu;
    [self openPanel:nil];
}

- (BOOL)applicationShouldHandleReopen:(NSApplication *)app hasVisibleWindows:(BOOL)visible {
    [self openPanel:nil];
    return NO;
}

- (void)applicationWillTerminate:(NSNotification *)notification {
    if (self.child.running) [self.child terminate];
    self.child = nil;
}

@end

int runMenu(char **args) {
    @autoreleasepool {
        NSApplication *app = NSApplication.sharedApplication;
        // NSApplication.delegate is weak. Hold the menu through the event loop.
        __attribute__((objc_precise_lifetime)) TenonMenu *owner = [TenonMenu new];
        NSMutableArray *command = [NSMutableArray array];
        for (int i = 0; args[i]; ++i) [command addObject:[NSString stringWithUTF8String:args[i]]];
        [command addObjectsFromArray:@[@"--no-browser", @"--json"]];
        owner.command = command;
        app.delegate = owner;
        [app run];
        return 0;
    }
}
