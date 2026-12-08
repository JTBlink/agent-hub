// With local Vite running, use: swift tests/browser/task-launch-heading-webkit.swift [origin] [theme]
import Cocoa
import WebKit

final class TaskLaunchHeadingTest: NSObject, WKNavigationDelegate {
    let web = WKWebView(frame: NSRect(x: 0, y: 0, width: 900, height: 720))
    let window = NSWindow(
        contentRect: NSRect(x: -10000, y: -10000, width: 900, height: 720),
        styleMask: [.titled], backing: .buffered, defer: false
    )

    func start() {
        web.navigationDelegate = self
        window.contentView = web
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(web)
        Timer.scheduledTimer(withTimeInterval: 30, repeats: false) { _ in
            print("FAIL: Task launch preview timed out")
            exit(1)
        }
        let args = Array(CommandLine.arguments.dropFirst())
        let origin = args.first ?? "http://127.0.0.1:1420"
        let appearance = args.dropFirst().first == "light" ? "&theme=light&text-size=xlarge" : ""
        web.load(URLRequest(url: URL(string:
            "\(origin)/tests/browser/product-preview.html?view=tasks\(appearance)")!))
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        NSApp.activate(ignoringOtherApps: true)
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(web)
        let script = #"""
        async function waitFor(description, read) {
          for (let attempt = 0; attempt < 100; attempt++) {
            const value = read();
            if (value) return value;
            await new Promise(resolve => setTimeout(resolve, 50));
          }
          throw new Error(`Missing ${description}`);
        }
        const find = selector => waitFor(selector, () => document.querySelector(selector));
        await waitFor('WebKit window focus', () => document.hasFocus());
        const issue = await find('tbody [data-task-title]');
        issue.click();
        const start = await find('aside[aria-label="任务详情"] button[aria-label="处理 Issue"]');
        const reference = start.closest('aside').querySelector('h2 span').textContent;
        start.click();
        const panel = await find('aside:has(form[aria-label="Agent 启动配置"])');
        const heading = panel.querySelector('h2');
        const showsTaskTitle = heading.textContent === `${reference} ${issue.title}`;
        const header = heading.closest('header');
        const focusedHeading = await waitFor('focus on task heading', () => heading.matches(':focus'));
        const focusedBackground = getComputedStyle(header).backgroundColor;
        const titleStyle = getComputedStyle(heading);
        const visibleOutline = titleStyle.outlineStyle !== 'none' &&
          titleStyle.outlineWidth !== '0px' && titleStyle.outlineColor !== 'rgba(0, 0, 0, 0)';
        start.focus();
        const stableHeader = focusedBackground === getComputedStyle(header).backgroundColor;
        const close = header.querySelector('button');
        close.focus();
        close.click();
        await waitFor('focus restored to task action', () => document.activeElement === start);
        return {
          showsTaskTitle,
          focusedHeading,
          visibleOutline,
          stableHeader,
          restoredFocus: document.activeElement === start,
        };
        """#
        web.callAsyncJavaScript(script, arguments: [:], in: nil, in: .page) { result in
            guard case .success(let value) = result,
                  let checks = value as? [String: Any],
                  checks["showsTaskTitle"] as? Bool == true,
                  checks["focusedHeading"] as? Bool == true,
                  checks["visibleOutline"] as? Bool == false,
                  checks["stableHeader"] as? Bool == true,
                  checks["restoredFocus"] as? Bool == true else {
                print("FAIL: \(result)")
                exit(1)
            }
            print("PASS: Task launch heading receives focus without changing appearance, and close restores focus")
            exit(0)
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        print("FAIL: \(error)")
        exit(1)
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let test = TaskLaunchHeadingTest()
test.start()
app.run()
