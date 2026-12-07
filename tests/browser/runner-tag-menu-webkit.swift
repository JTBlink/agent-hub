// Run against the local Vite server: swift tests/browser/runner-tag-menu-webkit.swift
import Cocoa
import WebKit

final class RunnerTagMenuTest: NSObject, WKNavigationDelegate {
    let web = WKWebView(frame: NSRect(x: 0, y: 0, width: 760, height: 720))

    func start() {
        web.navigationDelegate = self
        Timer.scheduledTimer(withTimeInterval: 30, repeats: false) { _ in
            print("FAIL: Runner tag menu did not render")
            exit(1)
        }
        let origin = CommandLine.arguments.dropFirst().first ?? "http://127.0.0.1:1420"
        web.load(URLRequest(url: URL(string:
            "\(origin)/tests/browser/product-preview.html?view=tasks&text-size=xlarge")!))
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        let script = #"""
        async function waitFor(description, find) {
          for (let attempt = 0; attempt < 100; attempt++) {
            const element = find();
            if (element) return element;
            await new Promise(resolve => setTimeout(resolve, 50));
          }
          throw new Error(`Missing ${description}`);
        }
        const find = selector => waitFor(selector, () => document.querySelector(selector));
        const findOption = label => waitFor(label, () => [...document.querySelectorAll('[role="option"]')]
          .find(option => option.textContent.trim() === label));
        (await find('[role="radio"][aria-label="Runner"]')).click();
        await find('[role="radio"][aria-label="Runner"][aria-checked="true"]');
        (await find('[role="combobox"][aria-label="平台"]')).click();
        (await findOption('GitHub')).click();
        const trigger = await find('[role="combobox"][aria-label="标签"]');
        trigger.click();
        const option = await findOption('local-macos-full-test-ci');
        const menu = document.getElementById(trigger.getAttribute('aria-controls'));
        const label = option.lastElementChild;
        const text = document.createRange();
        text.selectNodeContents(label);
        const bounds = menu.getBoundingClientRect();
        return {
          textScaled: document.documentElement.style.zoom === '1.2',
          singleLine: text.getClientRects().length === 1,
          fullLabel: text.getBoundingClientRect().right <= label.getBoundingClientRect().right + 1,
          widerThanTrigger: bounds.width > trigger.getBoundingClientRect().width,
          fitsWindow: bounds.left >= 0 && bounds.right <= window.innerWidth,
        };
        """#
        web.callAsyncJavaScript(script, arguments: [:], in: nil, in: .page) { result in
            let checks = ["textScaled", "singleLine", "fullLabel", "widerThanTrigger", "fitsWindow"]
            guard case .success(let value) = result,
                  let layout = value as? [String: Bool],
                  checks.allSatisfy({ layout[$0] == true }) else {
                print("FAIL: \(result)")
                exit(1)
            }
            print("PASS: Runner tag menu shows the full label on one line at 120%")
            exit(0)
        }
    }
}

let app = NSApplication.shared
let test = RunnerTagMenuTest()
test.start()
app.run()
