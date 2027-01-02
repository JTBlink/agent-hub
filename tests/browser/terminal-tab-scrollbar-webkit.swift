// Native macOS regression. Run with Vite on :1420.
import Cocoa
import WebKit

final class TerminalTabScrollbarRunner: NSObject, WKNavigationDelegate {
    let web = WKWebView(frame: NSRect(x: 0, y: 0, width: 500, height: 300))
    var timeout: Timer?

    override init() {
        super.init()
        web.navigationDelegate = self
        timeout = Timer.scheduledTimer(withTimeInterval: 20, repeats: false) { _ in
            print("FAIL: WebKit terminal tab scrollbar regression timed out")
            exit(1)
        }
        let origin = CommandLine.arguments.dropFirst().first ?? "http://127.0.0.1:1420"
        web.load(URLRequest(url: URL(string:
            "\(origin)/tests/browser/terminal-controls.html")!))
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        let script = """
        while (!document.querySelector('[role="tablist"] [title="Git Graph"]'))
          await new Promise(resolve => setTimeout(resolve, 50));
        const strip = document.querySelector('[role="tablist"]');
        // Match TerminalWorkspace, where the new menu follows the editor tabs.
        strip.append(document.querySelector('[data-new-terminal-fixture]').firstElementChild);
        const graph = [...strip.querySelectorAll('[role="tab"]')]
          .find(tab => tab.textContent === 'Git Graph');
        if (!graph) throw new Error('Missing Git Graph tab');
        const terminal = strip.querySelector('[role="tab"]');
        const checkSelectedTab = async (button) => {
          const focused = document.activeElement;
          button.click();
          // Let React commit the selection and the mutation observer reveal it.
          await Promise.resolve();
          await Promise.resolve();
          const tab = button.parentElement.getBoundingClientRect();
          const viewport = strip.getBoundingClientRect();
          if (button.getAttribute('aria-selected') !== 'true' ||
              tab.left < viewport.left - 1 || tab.right > viewport.right + 1)
            throw new Error('Selection must reveal the whole tab: ' + button.title);
          if (document.activeElement !== focused)
            throw new Error('Selection must preserve focus');
        };
        for (const width of [400, 500]) {
          document.querySelector('[data-terminal-controls]').style.width = width + 'px';
          for (const tab of strip.querySelectorAll('[role="tab"]'))
            tab.parentElement.style.minWidth = '240px';
          for (const dark of [false, true]) {
            document.documentElement.classList.toggle('dark', dark);
            graph.blur();
            strip.scrollLeft = 0;
            if (strip.scrollWidth <= strip.clientWidth)
              throw new Error('Fixture must overflow');
            if (strip.scrollHeight > strip.clientHeight || getComputedStyle(strip).overflowY !== 'hidden')
              throw new Error('Terminal tabs and new menu must fit without vertical scrolling');
            const gutter = getComputedStyle(strip, '::-webkit-scrollbar').height;
            const thumb = getComputedStyle(strip, '::-webkit-scrollbar-thumb');
            if (gutter !== '8px' || thumb.borderTopWidth !== '3px' ||
                thumb.borderBottomWidth !== '3px' || thumb.backgroundClip !== 'padding-box' ||
                thumb.borderRadius !== '999px')
              throw new Error('Expected a 2px rounded thumb in an 8px gutter, got ' + gutter);
            await checkSelectedTab(terminal);
            await checkSelectedTab(graph);
            await checkSelectedTab(terminal);
            graph.focus();
            await new Promise(resolve => setTimeout(resolve, 50));
            if (document.activeElement !== graph || strip.scrollLeft <= 0)
              throw new Error('Focusing an overflowed tab must scroll it into view: ' +
                JSON.stringify({focused: document.activeElement === graph, left: strip.scrollLeft}));
            graph.click();
            await new Promise(resolve => setTimeout(resolve, 50));
            if (graph.getAttribute('aria-selected') !== 'true')
              throw new Error('The overflowed tab must remain selectable');
          }
        }
        return true;
        """
        web.callAsyncJavaScript(script, arguments: [:], in: nil, in: .page) { result in
            guard case .success = result else {
                print("FAIL: \(result)")
                exit(1)
            }
            print("PASS: thin terminal tab scrollbar and reachable tabs in both themes")
            exit(0)
        }
    }
}

let app = NSApplication.shared
let runner = TerminalTabScrollbarRunner()
app.run()
