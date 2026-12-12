// With local Vite running, use: swift tests/browser/task-launch-heading-webkit.swift [origin] [theme] [--issue-details]
import Cocoa
import WebKit

final class TaskLaunchHeadingTest: NSObject, WKNavigationDelegate {
    let detailsOnly = CommandLine.arguments.contains("--issue-details")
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
            "\(origin)/tests/browser/product-preview.html?view=tasks&task-workflows\(appearance)")!))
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
        const findVisible = selector => waitFor(selector, () =>
          [...document.querySelectorAll(selector)].find(node => !node.closest('[hidden]')));
        await waitFor('WebKit window focus', () => document.hasFocus());
        const issue = await find('tbody [data-task-title]');
        const toggle = await find('button[aria-label="Agent 侧栏"]');
        const openComposerFirst = !new URLSearchParams(location.search).has('theme');
        let composerInputHeight;
        if (openComposerFirst && !detailsOnly) {
          toggle.click();
          await findVisible('button[aria-label="获取上下文"]');
          await findVisible('.agent-delivery-card button[type="submit"]');
          const input = await findVisible('.agent-delivery-card textarea');
          composerInputHeight = input.getBoundingClientRect().height;
        }
        issue.click();
        const start = await find('aside[aria-label="任务详情"] button[aria-label="处理 Issue"]');
        if (detailsOnly) {
          const status = start.closest('aside').querySelector('button[aria-label^="修改任务"]');
          const body = await find('aside[aria-label="任务详情"] article');
          const comment = await find('aside[aria-label="任务详情"] textarea[placeholder="添加评论…"]');
          const statusTop = status.getBoundingClientRect().top;
          const bodyTop = body.getBoundingClientRect().top;
          comment.scrollIntoView({block: 'end'});
          if (body.getBoundingClientRect().top >= bodyTop - 1 ||
              Math.abs(status.getBoundingClientRect().top - statusTop) >= 1) {
            return {failure: 'Scrolling the Issue body should keep its status below the title'};
          }
          status.click();
          const statusMenu = await findVisible('[role="menu"]');
          if (!statusMenu.textContent.includes('关闭为不计划处理')) {
            return {failure: 'The Issue status menu should remain usable after scrolling'};
          }
          statusMenu.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
          await waitFor('focus restored to Issue status', () => document.activeElement === status);
          return {issueDetails: true};
        }
        const reference = start.closest('aside').querySelector('h2 span').textContent;
        if (openComposerFirst) {
          const taskMode = await findVisible('button[aria-label="任务启动"]');
          taskMode.click();
        } else {
          toggle.click();
        }
        const issueMode = await findVisible('button[aria-label="Issue 模式"]');
        const taskCard = issueMode.closest('section');
        const configurationInCard = !!taskCard?.querySelector('dl') &&
          !!taskCard.querySelector('button[aria-label="来源工作树"]');
        const defaultsToComplete = issueMode.textContent.includes('完成 Issue');
        await waitFor('project implementation Skill', () =>
          taskCard.querySelector('fieldset').textContent.includes('项目自动选用 $demo-implement · AGENTS.md'));
        issueMode.click();
        const refine = await waitFor('refine issue option', () =>
          [...document.querySelectorAll('[role="option"]')]
            .find(option => option.textContent.trim() === '完善 Issue'));
        refine.click();
        const refineSelected = issueMode.textContent.includes('完善 Issue');
        await waitFor('project refinement Skill', () =>
          taskCard.querySelector('fieldset').textContent.includes('项目自动选用 $demo-refine · AGENTS.md'));
        toggle.click();
        start.click();
        const panel = await find('aside:has(form[aria-label="Agent 启动配置"])');
        const heading = panel.querySelector('h2');
        const showsTaskTitle = heading.textContent === `${reference} ${issue.title}`;
        const header = heading.closest('header');
        const compactHeader = !!header.querySelector('button[aria-label="自由指令"]') &&
          !panel.querySelector('button[aria-pressed][aria-label="任务启动"]');
        const focusedHeading = await waitFor('focus on task heading', () => heading.matches(':focus'));
        const launch = panel.querySelector('button[type="submit"]');
        const card = launch.closest('.agent-delivery-card');
        const input = card.querySelector('textarea[aria-label="本次任务补充要求"]');
        const draft = 'Verify the retry path';
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, draft);
        input.dispatchEvent(new Event('input', {bubbles: true}));
        const preview = card.querySelector('details');
        preview.querySelector('summary').click();
        const draftPreview = await waitFor('additional instructions in task preview', () => preview.querySelector('pre').textContent.includes(draft));
        const skillPicker = panel.querySelector('fieldset details');
        if (!skillPicker.open) skillPicker.querySelector('summary').click();
        const skillOption = await waitFor('available Skill', () =>
          skillPicker.querySelector('input[type="checkbox"]:enabled'));
        const skillName = skillOption.closest('label').querySelector('.font-medium').textContent;
        if (!skillOption.checked) skillOption.click();
        const promptPreview = await waitFor('Skill invocation by name', () => {
          const text = preview.querySelector('pre').textContent;
          return text.includes(`$${skillName}`) && text.includes('$demo-') && text;
        });
        const promptInstructions = promptPreview.split('当前任务上下文', 1)[0];
        const concisePrompt = promptInstructions.includes('先读当前工作树的 AGENTS.md') &&
          !promptInstructions.includes('SKILL.md');
        const footerVisible = preview.open && draftPreview &&
          launch.getBoundingClientRect().bottom <= card.parentElement.getBoundingClientRect().bottom;
        const matchesDefaultInputHeight = !composerInputHeight ||
          input.getBoundingClientRect().height === composerInputHeight;
        const focusedBackground = getComputedStyle(header).backgroundColor;
        const titleStyle = getComputedStyle(heading);
        const visibleOutline = titleStyle.outlineStyle !== 'none' &&
          titleStyle.outlineWidth !== '0px' && titleStyle.outlineColor !== 'rgba(0, 0, 0, 0)';
        start.focus();
        const stableHeader = focusedBackground === getComputedStyle(header).backgroundColor;
        const close = header.querySelector('button:last-child');
        close.focus();
        close.click();
        await waitFor('focus restored to task action', () => document.activeElement === start);
        return {
          showsTaskTitle,
          defaultsToComplete,
          refineSelected,
          focusedHeading,
          configurationInCard,
          compactHeader,
          concisePrompt,
          footerVisible,
          matchesDefaultInputHeight,
          visibleOutline,
          stableHeader,
          restoredFocus: document.activeElement === start,
        };
        """#
        web.callAsyncJavaScript(script, arguments: ["detailsOnly": detailsOnly], in: nil, in: .page) { result in
            if self.detailsOnly, case .success(let value) = result,
               let checks = value as? [String: Any], checks["issueDetails"] as? Bool == true {
                print("PASS: The Issue status stays visible and usable while its details scroll")
                exit(0)
            }
            guard case .success(let value) = result,
                  let checks = value as? [String: Any],
                  checks["showsTaskTitle"] as? Bool == true,
                  checks["defaultsToComplete"] as? Bool == true,
                  checks["refineSelected"] as? Bool == true,
                  checks["focusedHeading"] as? Bool == true,
                  checks["configurationInCard"] as? Bool == true,
                  checks["compactHeader"] as? Bool == true,
                  checks["concisePrompt"] as? Bool == true,
                  checks["footerVisible"] as? Bool == true,
                  checks["matchesDefaultInputHeight"] as? Bool == true,
                  checks["visibleOutline"] as? Bool == false,
                  checks["stableHeader"] as? Bool == true,
                  checks["restoredFocus"] as? Bool == true else {
                print("FAIL: \(result)")
                exit(1)
            }
            print("PASS: The Agent sidebar exposes both issue modes, retains focus and shares the delivery footer")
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
