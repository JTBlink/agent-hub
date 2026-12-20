// With Vite running: swift tests/browser/agent-sidebar-images-webkit.swift [origin] [light]
import Cocoa
import WebKit

final class SidebarTest: NSObject, WKNavigationDelegate {
    let web: WKWebView = {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        return WKWebView(frame: NSRect(x: 0, y: 0, width: 900, height: 740), configuration: configuration)
    }()
    var resultPoll: Timer?
    let window = NSWindow(contentRect: NSRect(x: -10000, y: -10000, width: 900, height: 740),
                          styleMask: [.titled], backing: .buffered, defer: false)

    func start() {
        let args = Array(CommandLine.arguments.dropFirst())
        let origin = args.first ?? "http://127.0.0.1:1420"
        let light = args.dropFirst().first == "light"
        let appearance = light ? "&theme=light&text-size=xlarge" : ""
        if light { window.setContentSize(NSSize(width: 650, height: 740)) }
        window.contentView = web
        window.makeKeyAndOrderFront(nil)
        web.navigationDelegate = self
        Timer.scheduledTimer(withTimeInterval: 50, repeats: false) { [weak self] _ in
            self?.web.evaluateJavaScript("window.agentSidebarPhase") { value, _ in
                print("FAIL: Sidebar test timed out waiting for \(value ?? "the test page")")
                exit(1)
            }
        }
        web.load(URLRequest(url: URL(string:
            "\(origin)/tests/browser/product-preview.html?view=terminal\(appearance)")!))
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        resultPoll?.invalidate()
        let script = #"""
        const run = async () => {
        const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
        async function waitFor(label, read) {
          window.agentSidebarPhase = label;
          const deadline = Date.now() + 11000;
          do {
            const result = read();
            if (result) return result;
            await pause(50);
          } while (Date.now() < deadline);
          throw Error("Missing " + label);
        }
        const query = selector => document.querySelector(selector);
        const check = (test, label) => { if (!test) throw Error(label); };
        const toggle = await waitFor("Agent sidebar toggle", () => query('button[aria-label="Agent 侧栏"]'));
        const target = {session: "default", workspace_id: "qa", pane_id: "hc:qa", terminal_id: "qa", revision: 1, agent_session: null};
        const directCore = {...target, session: "hc:sidebar"};
        const useCore = new URLSearchParams(location.search).get("theme") === "light";
        const expectedAgent = useCore ? "claude" : "codex";
        const expectedAgentLabel = useCore ? "Claude Code" : "Codex";
        let defaultAgent = useCore ? "claude_code" : "codex";
        const baseline = window.__TAURI_INTERNALS__.invoke;
        const deliveries = [];
        const launches = [];
        const terminalLaunches = [];
        const terminalPrompts = [];
        const terminalAttachments = [];
        const terminalOutput = new Set();
        const skillRequests = [];
        const skill = name => ({name, dir_name: name, description: "Synthetic Skill " + name});
        let sentWorkspace;
        let settle;
        window.__TAURI_INTERNALS__.invoke = async (command, args, options) => {
          switch (command) {
            case "agent_launch_settings":
              return { document: { schema_version: 1, default_agent: defaultAgent, instructions: {} }, revision: "qa", defaults: { codex: "codex" } };
            case "get_global_skill_mentions": {
              skillRequests.push(command);
              return args.agent === "codex" ? [skill("review-global"), skill("review-project")] : [];
            }
            case "get_project_skill_mentions": {
              skillRequests.push(command);
              // The backend returns only this Agent's enabled skills.
              return args.agent === "codex" ? [skill("review-project")] : [skill("other-agent")];
            }
            case "herdr_inventory": return { installed: true, core_installed: true, sessions: [] };
            case "herdr_ensure":
              check(args.session === "default", "Instructions must use the project session");
              sentWorkspace = {project_id: args.projectId, path: args.worktreePath, target};
              return sentWorkspace;
            case "terminal_create": {
              const session = await baseline(command, args, options);
              if (args.launch?.kind === "agent") {
                terminalLaunches.push({args, id: session.id});
                if (useCore) return {...session, core_terminal: directCore};
              }
              return session;
            }
            case "terminal_ack": terminalOutput.add(args.id); return baseline(command, args, options);
            case "terminal_agent_prompt": terminalPrompts.push(args); return;
            case "herdr_action":
              if (args.action === "continue_prompt") throw Error("Unexpected prompt to the Agent tab");
              return baseline(command, args, options);
            case "herdr_terminal_create": {
              terminalAttachments.push(args.request.target);
              return baseline("terminal_create", {events: args.events, worktreePath: args.request.worktree_path}, options);
            }
            case "preview_request": {
              deliveries.push(args.request);
              return { context_path: "/tmp/sidebar-qa/context.md" };
            }
            case "herdr_start_agent": {
              if (args.input.prompt.includes("Keep this draft")) {
                terminalPrompts.push({id: args.target.session, prompt: args.input.prompt});
                return {target, warning: null};
              }
              launches.push(args.input.prompt);
              if (launches.length === 1) await new Promise((_, reject) => {
                settle = () => reject(Error("AGENT_LAUNCH_SETTINGS_RECOVERY_BUSY"));
              });
              return { target, warning: null };
            }
            default: return baseline(command, args, options);
          }
        };
        toggle.click();
        const tab = name => [...document.querySelectorAll('[role="tablist"][aria-label="Agent"] [role="tab"]')].find(node => node.textContent.trim() === name);
        const sidebarTerminal = await waitFor("terminal tab", () => tab("Agent"));
        await waitFor("Herdr default Agent icon", () => {
          const icon = sidebarTerminal.querySelector(`[title="${expectedAgentLabel}"] img`);
          return icon?.complete && icon.naturalWidth > 0 && icon.getBoundingClientRect().width > 0;
        });
        const sidebarHeader = sidebarTerminal.closest("header");
        const headerHeight = sidebarHeader.getBoundingClientRect().height;
        const headerStaysFixed = () => {
          sidebarHeader.scrollTop = 8;
          return sidebarHeader.scrollTop === 0 && sidebarHeader.scrollHeight <= sidebarHeader.clientHeight + 1 &&
            sidebarHeader.getBoundingClientRect().height === headerHeight;
        };
        check(headerStaysFixed(), "The sidebar header must have a fixed height without vertical scrolling");
        const actions = tab("指令");
        const actionsPanel = () => document.getElementById(tab("指令").getAttribute("aria-controls"));
        const terminalPanel = () => document.getElementById(tab("Agent").getAttribute("aria-controls"));
        const setDraft = (area, value) => {
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(area, value);
          area.dispatchEvent(new InputEvent("input", {bubbles: true, inputType: "insertText"}));
        };
        const directDraft = actionsPanel().querySelector("textarea");
        const directWorkspace = actionsPanel().querySelector('select[aria-label="项目工作区"]');
        if (!directWorkspace.value) {
          directWorkspace.value = directWorkspace.options[1].value;
          directWorkspace.dispatchEvent(new Event("change", {bubbles: true}));
        }
        const expectedWorktree = await waitFor("selected workspace checkout", () => {
          const path = actionsPanel().querySelector('[role="combobox"][aria-label="项目工作区"]')?.title;
          return path && path !== "项目工作区" && path;
        });
        const sidebarRoute = location.href;
        setDraft(directDraft, "Keep this draft while inspecting the terminal");
        actions.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowRight", bubbles: true}));
        check(document.activeElement === sidebarTerminal && terminalLaunches.length === 0 &&
          actions.getAttribute("aria-selected") === "true", "Arrow navigation started the Agent");
        sidebarTerminal.click();
        await waitFor("one embedded Agent with xterm output", () => terminalLaunches.length === 1 &&
          terminalOutput.has(terminalLaunches[0].id) && terminalPanel().querySelector(".xterm-screen")?.getBoundingClientRect().height > 0)
          .catch(error => { throw Error(error.message + ": " + JSON.stringify({launches: terminalLaunches.length, panel: terminalPanel().textContent})); });
        check(actionsPanel().getBoundingClientRect().height === 0 && terminalPanel().getBoundingClientRect().height > 0 &&
          terminalLaunches[0].args.launch.agent === expectedAgent && terminalLaunches[0].args.worktreePath === expectedWorktree &&
          terminalLaunches[0].args.launch.sidebar_agent === true && terminalLaunches[0].args.launch.core_session === undefined &&
          launches.length === 0 && location.href === sidebarRoute, "Expected an independent sidebar Agent in the selected workspace");
        check(headerStaysFixed(), "Switching to the Agent changed the header height");
        actions.click();
        check(directDraft.value === "Keep this draft while inspecting the terminal", "Tab switch lost the draft");
        tab("Agent").click();
        check(terminalLaunches.length === 1, "Reopening the terminal started a second Agent");
        toggle.click();
        await waitFor("hidden sidebar", () => terminalPanel().getBoundingClientRect().height === 0);
        toggle.click();
        await waitFor("same terminal after reopening", () => terminalPanel().getBoundingClientRect().height > 0);
        check(terminalLaunches.length === 1, "Reopening the sidebar started a second Agent");
        tab("指令").click();
        directDraft.form.requestSubmit();
        await waitFor("instruction sent", () => terminalPrompts.length === 1 && directDraft.value === "");
        check(terminalPrompts[0].id === (useCore ? "default" : terminalLaunches[0].id) &&
          terminalPrompts[0].prompt.includes("Keep this draft") &&
          launches.length === 0, "The instruction went to the wrong session");
        tab("Agent").click();
        toggle.click();
        await waitFor("sidebar hidden while changing settings", () => sidebarHeader.getBoundingClientRect().height === 0);
        defaultAgent = useCore ? "codex" : "claude_code";
        toggle.click();
        const updatedAgent = useCore ? "Codex" : "Claude Code";
        await waitFor("updated default on reopening the sidebar", () => tab("Agent").querySelector(`[title="${updatedAgent}"] img`) &&
          tab("指令").getAttribute("aria-selected") === "true");
        check(terminalLaunches.length === 1, "Changing the default unexpectedly started a new Agent");
        defaultAgent = "codex";
        toggle.click();
        await waitFor("sidebar hidden before restoring Codex", () => sidebarHeader.getBoundingClientRect().height === 0);
        toggle.click();
        await waitFor("Codex selected for the next draft", () => tab("Agent").querySelector('[title="Codex"] img'));
        const area = await waitFor("composer", () => query('.agent-delivery-card textarea[aria-label="给 Agent 的请求"]'));
        const form = area.form;
        await waitFor("composer focus when sidebar opens", () => document.activeElement === area);
        const capture = query('button[aria-label="获取上下文"]');
        const nextProject = [...directWorkspace.options].find(option => option.value && option.value !== directWorkspace.value);
        check(nextProject, "Expected a second workspace for the send-first scenario");
        directWorkspace.value = nextProject.value;
        directWorkspace.dispatchEvent(new Event("change", {bubbles: true}));
        setDraft(area, "Preserve this instruction while refreshing context");
        capture.click();
        await waitFor("context captured without replacing the draft", () => area.value === "Preserve this instruction while refreshing context" &&
          form.querySelector('button[aria-label^="移除卡片"]'));
        const header = tab("指令").closest("header");
        const closeSidebar = header?.querySelector('button[aria-label="关闭"]');
        const rowCenter = element => {
          const bounds = element.getBoundingClientRect();
          return bounds.top + bounds.height / 2;
        };
        check(header && closeSidebar && header.contains(tab("Agent")) && header.contains(capture) &&
          [tab("Agent"), capture, closeSidebar].every(element => Math.abs(rowCenter(element) - rowCenter(tab("指令"))) < 1),
          "Tabs and sidebar actions must share one header row");
        check(capture.title === "获取上下文" && capture.getAttribute("aria-label") === "获取上下文" &&
          capture.getBoundingClientRect().width > 0 &&
          capture.querySelector("svg")?.getBoundingClientRect().width > 0 &&
          closeSidebar.getBoundingClientRect().right <= header.getBoundingClientRect().right,
          "Sidebar actions need visible controls and accessible labels at both widths");
        const add = form.querySelector('button[aria-label="添加上下文"]');
        const picker = form.querySelector('input[type=file]');
        check(add && picker && picker.multiple && picker.accept.includes("image/png"), "Missing image picker");
        const imageAction = () => query('[role=menuitem][title="添加图片"]');
        const press = (element, key, options = {}) => element.dispatchEvent(
          new KeyboardEvent("keydown", {key, bubbles: true, cancelable: true, ...options})
        );
        const workspace = actionsPanel().querySelector('select[aria-label="项目工作区"]');
        if (!workspace.value) {
          workspace.value = workspace.options[1].value;
          workspace.dispatchEvent(new Event("change", {bubbles: true}));
        }
        area.focus();
        const type = (value, cursor = value.length) => {
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(area, value);
          area.setSelectionRange(cursor, cursor);
          area.dispatchEvent(new InputEvent("input", {bubbles: true, inputType: "insertText"}));
        };
        const skillMenu = () => query('[role=listbox][aria-label="选择 Skill"]');
        const option = label => [...(skillMenu()?.querySelectorAll('[role=option]') ?? [])]
          .find(node => node.textContent.startsWith("$" + label));
        type("请用$");
        const skillList = await waitFor("installed Skill suggestions", () => option("review-project") && skillMenu()).catch(error => {
          throw Error(error.message + ": " + JSON.stringify({
            reads: skillRequests,
            draft: area.value,
            list: skillMenu()?.parentElement.textContent,
            agent: form.querySelector('select[aria-label="Agent"]')?.value,
          }));
        });
        const skillBounds = skillList.parentElement.getBoundingClientRect();
        check(skillBounds.width > 0 && skillBounds.left >= 0 && skillBounds.top >= 0 &&
          skillBounds.right <= innerWidth && skillBounds.bottom <= innerHeight, "Skill suggestions outside viewport");
        check(!option("other-agent") && skillList.querySelectorAll('[role=option]').length === 2,
          "Skill suggestions included the wrong Agent or a duplicate");
        const reads = skillRequests.length;
        type("请用 $re 处理", 6);
        await waitFor("filtered Skill suggestions", () => option("review-global"));
        check(skillRequests.length === reads, "Filtering rescanned installed Skills");
        check(!press(area, "ArrowDown"), "ArrowDown did not navigate Skill suggestions");
        await waitFor("highlighted Skill", () => option("review-project")?.getAttribute("aria-selected") === "true");
        check(!press(area, "Tab"), "Tab did not choose the highlighted Skill");
        await waitFor("selected Skill in the draft", () => area.value === "请用 $review-project 处理");
        check(launches.length === 0 && !skillMenu() && document.activeElement === area, "Skill selection sent the request or lost focus");
        check(area.selectionStart === "请用 $review-project".length && area.selectionEnd === area.selectionStart,
          "Tab did not place the caret after the Skill");
        check(press(area, "Tab"), "Tab was intercepted with the suggestions closed");
        type(area.value + " $no-match");
        await waitFor("no matching Skills", () => skillMenu()?.parentElement.textContent.includes("没有匹配的 Skill"));
        check(!press(area, "Escape"), "Escape did not close suggestions");
        await waitFor("closed Skill suggestions", () => !skillMenu());
        check(area.value.endsWith("$no-match"), "Escape altered the draft");
        type("请用 $unmatched");
        await waitFor("no results before Tab", () => skillMenu()?.parentElement.textContent.includes("没有匹配的 Skill"));
        check(press(area, "Tab"), "Tab was intercepted without a matching Skill");
        await waitFor("empty suggestions close on Tab", () => !skillMenu());
        type("请用 $review-p");
        await waitFor("Skill suggestion before Enter", () => option("review-project"));
        check(press(area, "Tab", {shiftKey: true}) && area.value === "请用 $review-p",
          "Shift+Tab changed the draft or blocked reverse navigation");
        check(!press(area, "Enter"), "Enter did not choose a Skill");
        await waitFor("Enter selection inserted a Skill", () => area.value === "请用 $review-project ");
        type("请用 $rev");
        (await waitFor("Skill suggestion for pointer selection", () => option("review-global"))).click();
        await waitFor("pointer selection inserted a Skill", () => area.value === "请用 $review-global ");
        const preview = form.querySelector("details");
        check(preview.textContent.includes("$review-global"), "Skill missing from the send preview");
        check(!imageAction() && !form.querySelector('button[aria-label="添加图片"]'), "Image action visible without opening +");
        press(add, "ArrowDown");
        const menuItem = await waitFor("image menu item", imageAction);
        const menu = menuItem.closest('[role=menu]');
        await waitFor("menu item focus", () => document.activeElement === menuItem);
        const bounds = menu.getBoundingClientRect();
        check(bounds.left >= 0 && bounds.top >= 0 && bounds.right <= innerWidth && bounds.bottom <= innerHeight,
          "Attachment menu outside viewport");
        press(menuItem, "Escape");
        await waitFor("menu closes and restores focus", () => !imageAction() && document.activeElement === add);
        add.click();
        let pickerOpened = false;
        picker.addEventListener("click", event => {
          event.preventDefault();
          pickerOpened = true;
        }, {once: true});
        (await waitFor("image menu reopens", imageAction)).click();
        await waitFor("image picker action", () => pickerOpened && !imageAction());
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 12;
        canvas.getContext("2d").fillRect(0, 0, 12, 12);
        const canvasPng = () => {
          const binary = atob(canvas.toDataURL("image/png").split(",")[1]);
          return new Blob([Uint8Array.from(binary, byte => byte.charCodeAt(0))], {type: "image/png"});
        };
        const blob = canvasPng();
        function transfer(name, content = blob) {
          const data = new DataTransfer();
          data.items.add(new File([content], name, {type: "image/png"}));
          return data;
        }
        picker.files = transfer("selected.png").files;
        picker.dispatchEvent(new Event("change", {bubbles: true}));
        await waitFor("selected image", () => form.querySelector('button[aria-label="移除卡片 selected.png"]'));
        check(!picker.files.length, "Image picker did not reset");
        const text = new DataTransfer();
        text.setData("text/plain", "ordinary text");
        check(area.dispatchEvent(new ClipboardEvent("paste", {clipboardData: text, bubbles: true, cancelable: true})), "Plain text paste was intercepted");
        const pasted = new ClipboardEvent("paste", {clipboardData: transfer("pasted.png"), bubbles: true, cancelable: true});
        check(!area.dispatchEvent(pasted), "Image paste was not handled");
        const removePasted = await waitFor("pasted image", () => form.querySelector('button[aria-label="移除卡片 pasted.png"]'));
        check(form.querySelectorAll('img[src^="data:image/png;base64,"]').length === 2, "Thumbnails missing");
        removePasted.click();
        await waitFor("pasted image removed", () => !form.contains(removePasted));
        canvas.width = canvas.height = 1400;
        const context = canvas.getContext("2d");
        const pixels = context.createImageData(canvas.width, canvas.height);
        let seed = 1;
        for (let index = 0; index < pixels.data.length; index += 4) {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          pixels.data[index] = seed >>> 24;
          pixels.data[index + 1] = (seed >>> 16) & 255;
          pixels.data[index + 2] = (seed >>> 8) & 255;
          pixels.data[index + 3] = 255;
        }
        context.putImageData(pixels, 0, 0);
        const screenshot = canvasPng();
        check(screenshot.size > 3 * 1024 * 1024, "Screenshot fixture must exceed the attachment limit");
        const largePaste = new ClipboardEvent("paste", {
          clipboardData: transfer("screenshot.png", screenshot), bubbles: true, cancelable: true
        });
        check(!area.dispatchEvent(largePaste), "Large screenshot paste was not handled");
        const removeScreenshot = await waitFor("large screenshot attached", () =>
          form.querySelector('button[aria-label="移除卡片 screenshot.png"]'));
        const resized = await waitFor("resized thumbnail", () =>
          [...form.querySelectorAll('img')].find(img => img.naturalWidth > 12));
        check(resized.naturalWidth < canvas.width && resized.src.split(",")[1].length <= 3 * 1024 * 1024,
          "Pasted screenshot exceeds the delivery limit");
        removeScreenshot.click();
        await waitFor("screenshot removed", () => !form.contains(removeScreenshot));
        const send = form.querySelector('button[type=submit]');
        await waitFor("send enabled", () => !send.disabled);
        const width = send.getBoundingClientRect().width;
        check(send.title === "Enter 发送 · Shift+Enter 换行", "Missing send shortcut hint");
        check(press(area, "Enter", {shiftKey: true}), "Shift+Enter did not allow a newline");
        check(press(area, "Enter", {isComposing: true}), "IME confirmation was intercepted");
        check(launches.length === 0, "Modified or composing Enter sent the request");
        check(!press(area, "Enter"), "Enter did not handle sending");
        await waitFor("send in flight", () => settle && send.getAttribute("aria-busy") === "true");
        check(send.disabled && send.getAttribute("aria-label") === "正在发送…", "Missing in-button loading state");
        check(send.getBoundingClientRect().width === width, "Button resized in flight");
        check(add.disabled, "Attachment menu stayed enabled during send");
        form.requestSubmit();
        check(launches.length === 1, "Duplicate launch");
        check(deliveries.length === 1 && deliveries[0].images.length === 1 &&
          deliveries[0].images[0].startsWith("iVBORw0KGgo") &&
          deliveries[0].text.includes("selected.png") &&
          deliveries[0].text.includes("$review-global") &&
          !deliveries[0].text.includes("pasted.png"), "Expected only the selected PNG in the delivery packet");
        check(launches[0].includes("/tmp/sidebar-qa/context.md"), "Agent prompt lost attachment context");
        settle();
        await waitFor("retry enabled", () => !send.disabled && form.querySelector('[role=alert]'));
        check(form.querySelector('button[aria-label="移除卡片 selected.png"]'), "Image draft lost on failure");
        send.click();
        await waitFor("successful send clears draft", () => !form.querySelector('button[aria-label="移除卡片 selected.png"]'));
        check(deliveries.length === 1 && launches.length === 2, "Retry did not reuse delivery packet");
        const openTerminal = await waitFor("open sent Agent", () => query('button[aria-label="打开终端"]'));
        openTerminal.click();
        await waitFor("project terminal attached", () => terminalAttachments.some(item =>
          item.session === target.session && item.pane_id === target.pane_id && item.terminal_id === target.terminal_id));
        const route = new URL(query("#preview-route").textContent, location.origin);
        check(route.pathname === "/project/" + sentWorkspace.project_id &&
          route.searchParams.get("worktree") === sentWorkspace.path &&
          tab("指令").getAttribute("aria-selected") === "true" && terminalLaunches.length === 1 &&
          launches.length === 2, "Opening the sent terminal replaced the Agent tab");
        tab("Agent").click();
        await waitFor("independent Agent after sending", () => terminalLaunches.length === 2);
        check(terminalLaunches[1].args.launch.sidebar_agent === true && launches.length === 2,
          "Agent tab reused the project terminal or resent its prompt");
        return "PASS: Independent Agent tab, project attachment, draft, Skill selection, image delivery, retry";
        };
        window.agentSidebarResult = null;
        void run().then(
          result => { window.agentSidebarResult = result; },
          error => { window.agentSidebarResult = "FAIL: " + error.message; }
        );
        """#
        webView.evaluateJavaScript(script) { [weak self] _, error in
            if let error = error { print("FAIL: \(error)"); exit(1) }
            self?.resultPoll = Timer.scheduledTimer(withTimeInterval: 0.2, repeats: true) { [weak webView] _ in
                webView?.evaluateJavaScript("window.agentSidebarResult") { value, _ in
                    guard let result = value as? String else { return }
                    print(result)
                    exit(result.hasPrefix("PASS:") ? 0 : 1)
                }
            }
        }
    }
}

let app = NSApplication.shared
let test = SidebarTest()
test.start()
app.run()
