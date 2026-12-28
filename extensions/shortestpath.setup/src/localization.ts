/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';

const english: Readonly<Record<string, string>> = {
	'更改会自动保存。更多选项见{0}。': 'Changes save automatically. See {0} for more options.',
	'可使用内置字体 Fira Code，也可从系统字体中选择。': 'Use the bundled Fira Code font or choose an installed font.',
	'字体连字': 'Font Ligatures',
	'。更改语言需要重新启动。': '. Changing the language requires a restart.',
	'紧凑导航': 'Compact Navigation',
	'缩窄左侧导航栏，为编辑区留出更多空间。': 'Make the left navigation bar narrower to give the editor more room.',
	'自动模式会根据设备表现调整。所有模式都遵循系统的辅助功能设置。': 'Auto adjusts to device performance. All modes respect system accessibility settings.',
	'稍后保存': 'Save after a delay',
	'离开编辑区时保存': 'Save when leaving the editor',
	'保存文件或粘贴代码时自动整理格式。': 'Format code when saving a file or pasting code.',
	'设置默认的缩进、换行和大括号样式。': 'Set the default indentation, line wrapping, and brace style.',
	'显示变量类型': 'Show Variable Types',
	'在使用 auto 等写法时，在变量旁显示实际类型。': 'Show the inferred type next to variables declared with auto or similar syntax.',
	'补全函数参数': 'Complete Function Parameters',
	'补全函数时插入参数名占位符。': 'Insert parameter placeholders when completing function calls.',
	'突出显示错误行': 'Highlight Error Lines',
	'在代码行中直接显示错误和警告。': 'Show errors and warnings directly on the affected lines.',
	'用于评测和直接运行代码。': 'Applies when judging or running code directly.',
	'自动删除编译产物': 'Delete Compiled Programs Automatically',
	'适用于评测和直接运行生成的程序。': 'Applies to programs built for judging or direct runs.',
	'程序运行结束后保留多少秒。填 0 可立即删除。': 'How many seconds to keep the program after it exits. Enter 0 to delete it immediately.',
	'检查代码能否正常编译、运行和显示提示。': 'Check whether code can compile, run, and show code suggestions.',
	'通过评测工具新建 C++ 文件时，会自动填入这段代码。': 'New C++ files created through the judging tool start with this code.',
	'设置题目下载、运行评测和提交方式。': 'Configure problem downloads, test runs, and submission options.',
	'自定义提交脚本': 'Custom Submission Scripts',
	'为不同评测网站设置自动填写提交表单的脚本。': 'Set up scripts that fill in submission forms on different judges.',
	'按题目分类存放': 'Organize Imported Problems by Category',
	'将 ShortestPath OJ 的新题目按分类放入专题文件夹，已有解答的位置不变。': 'Sort new ShortestPath OJ problems into folders by category. Existing solutions stay where they are.',
	'当原网站和 VJudge 都支持提交时，选择默认使用哪一个。': 'Choose which site to use by default when both the original judge and VJudge support submission.',
	'原评测网站': 'Original Judge',
	'速记默认网页': 'Default Notes Website',
	'每道题首次打开速记网页时使用此网址。之后恢复上次访问的网址。': 'Use this address the first time you open Notes Website for a problem. Later openings restore the last address.',
	'网页深色模式': 'Dark Mode for Web Pages',
	'选择内置浏览器中的网页何时使用深色。': 'Choose when pages in the built-in browser use dark colors.',
	'保留网站自带的深色主题。': 'Keep the website’s own dark theme.',
	'保持原样的网站': 'Websites to Leave Unchanged',
	'在 AtCoder 页面启用额外的浏览功能。已打开的页面需要刷新。': 'Enable extra browsing features on AtCoder. Refresh any pages that are already open.',
	'在 Codeforces 页面启用额外的浏览功能。已打开的页面需要刷新。': 'Enable extra browsing features on Codeforces. Refresh any pages that are already open.',
	'在插件页面浏览和安装插件。': 'Browse and install extensions from the Extensions page.',
	'检查编译环境，并设置编辑器、代码模板和保存位置。': 'Check the compiler setup and choose editor preferences, a code template, and where to save code.',
	'有新版本时可前往下载。': 'Open the download page when a new version is available.',
	'这些规则会自动保存，作为代码格式化的默认样式。项目已有自己的规则时，会优先使用项目的规则。': 'Changes save automatically and set the default formatting style. A project’s own formatting rules take precedence.',
	'默认风格': 'Default Style',
	'未在此页列出的规则会沿用这个风格。': 'Formatting rules not shown here use this style.',
	'选择哪些短小的条件语句可以写在一行。': 'Choose which short conditional statements can stay on one line.',
	'始终换行': 'Always wrap',
	'仅没有 else 时允许': 'Only without else',
	'仅允许第一条 if': 'Only the first if',
	'允许 if 和 else': 'Allow if and else',
	'所有函数都换行': 'Wrap all functions',
	'仅类内定义的函数': 'Only functions defined inside a class',
	'仅空函数': 'Only empty functions',
	'空函数和类内定义的函数': 'Empty functions and functions defined inside a class',
	'所有短函数': 'All short functions',
	'每行字符上限': 'Maximum Characters Per Line',
	'超过此长度时尽量换行。填 0 表示不限长度。': 'Wrap lines when possible beyond this length. Enter 0 for no limit.',
	'缩进宽度': 'Indentation Width',
	'Tab 宽度': 'Tab Width',
	'一个 Tab 显示为几个空格的宽度。': 'How many spaces wide a tab appears.',
	'何时用 Tab 缩进': 'When to Use Tabs',
	'选择缩进时使用 Tab 还是空格。': 'Choose whether indentation uses tabs or spaces.',
	'始终使用空格': 'Always use spaces',
	'仅行首缩进用 Tab': 'Tabs for indentation only',
	'行首缩进和续行都用 Tab': 'Tabs for indentation and continuation lines',
	'尽量使用 Tab': 'Use tabs when possible',
	'访问标签缩进': 'Access Label Indentation',
	'public、private 和 protected 相对类成员的缩进。负数向左。': 'Indent public, private, and protected relative to class members. Negative values move them left.',
	'左大括号位置': 'Opening Brace Placement',
	'左大括号留在行尾': 'Keep opening braces on the same line',
	'Linux（函数、命名空间和类换行）': 'Linux (wrap for functions, namespaces, and classes)',
	'Mozilla（枚举、函数、类和结构体换行）': 'Mozilla (wrap for enums, functions, classes, and structs)',
	'所有左大括号另起一行': 'Wrap all opening braces',
	'大括号换行并多缩进一级': 'Wrap and indent braces',
	'GNU': 'GNU',
	'使用自定义换行规则': 'Use custom brace rules',
	'尽量不换行': 'Avoid wrapping',
	'仅后续声明占多行时换行': 'Wrap only if the declaration spans multiple lines',
	'int* p': 'int* p',
	'int *p': 'int *p',
	'int * p': 'int * p',
	'行尾注释前的空格数': 'Spaces Before Trailing Comments',
	'定义之间的空行': 'Blank Lines Between Definitions',
	'保留原有空行': 'Keep existing blank lines',
	'不添加空行': 'Do not add blank lines',
	'始终添加空行': 'Always add a blank line',
	'格式化使用的 C++ 版本': 'C++ Version for Formatting',
	'自动判断': 'Detect automatically',
	'最新支持的版本': 'Latest supported version',
	'查看规则文件': 'View Rules File',
	'更改会自动保存。编译选项在“编译器”中设置。': 'Changes save automatically. Set build options under Compiler.',
	'每个测试用例的时间上限（毫秒）': 'Time Limit Per Test Case (ms)',
	'编译成功时隐藏编译信息': 'Hide Compiler Messages on Success',
	'忽略程序的错误输出': 'Ignore Error Output from the Program',
	'测试数据和生成程序的保存位置': 'Location for Test Data and Built Programs',
	'将题目记录集中存放': 'Keep Problem Records Together',
	'打开题目文件时显示评测面板': 'Show the Test Panel When Opening a Problem File',
	'选择常用的命名方式，或自行编写模板。': 'Choose a preset naming style or write your own template.',
	'预览 Codeforces 第 2078 场 A 题的 C++ 文件名。': 'Preview the C++ filename for Codeforces contest 2078, problem A.',
	'按网站设置文件名': 'Filenames by Website',
	'无法保存文件名规则。请检查各评测网站的命名模板。': 'Could not save the filename rules. Check the naming template for each judge.',
	'各评测网站可使用自己的命名模板。': 'Each judge can use its own filename template.',
	'VJudge 链接后缀': 'VJudge Link Suffix',
	'代码区占用宽度（10%–90%）': 'Code Editor Width (10%–90%)',
	'编译环境尚未准备好。打开设置中的“编译器 → 编程环境检查”，运行修复后重试。': 'The compiler setup isn’t ready. Open Compiler → Programming Environment Check in Settings, run the repair, then try again.',
	'编译器缺少所需文件。打开设置中的“编译器 → 编程环境检查”进行修复，再重新检查。': 'The compiler is missing required files. Open Compiler → Programming Environment Check in Settings to run the repair, then check again.',
	'检查未通过。展开此步骤查看原因，也可以打开设置中的“编译器 → 编程环境检查”。如果问题持续，请导出日志。': 'The check failed. Expand this step for details or open Compiler → Programming Environment Check in Settings. Export the logs if the problem continues.',
	'如果字体支持，可将 ->、!=、<= 等组合显示为一个符号。': 'If the font supports it, display combinations like ->, !=, and <= as a single symbol.',
	'正在配置…': 'Setting up…',
	'配置未完成。展开失败的步骤查看原因，然后重试。': 'Setup isn’t complete. Expand the failed step for details, then try again.',
	'格式化规则': 'Formatting Rules',
	'评测设置': 'Test Settings',
	'编程环境检查': 'Programming Environment Check',
	'每行填写一个网站，例如 www.example.com。请去掉 https:// 和后面的页面路径。': 'Enter one website per line, such as www.example.com. Omit https:// and any page path.',
	'查看编译、运行和代码提示的检查结果。': 'Review the results for compiling, running, and code suggestions.',
	'重新查找编译器': 'Find Compiler Again',
	'修复编程环境': 'Repair Programming Environment',
	'正常': 'Working',
	'需要注意': 'Needs Attention',
	'检查失败': 'Check Failed',
	'初始设置步骤': 'Setup Steps',
	'编译、运行和代码提示均已通过检查。': 'Builds, runs, and code suggestions all passed their checks.',
	'选择代码字体、缩进和颜色主题。': 'Choose the code font, indentation, and color theme.',
	'毛玻璃': 'Translucent Materials',
	'自动': 'Auto',
	'禁用': 'Disable',
	'自动按设备性能和启动耗时调整。启用仍遵循系统减少透明度和高对比设置。': 'Auto adjusts to device performance and startup time. Enable still respects system reduced transparency and high contrast settings.',
	'当前 IDE 版本不支持此功能，请升级 IDE。': 'This feature is not supported by this IDE version. Please upgrade the IDE.',
	'导出环境检测日志': 'Export Environment Check Logs',
	'导出日志': 'Export Logs',
	'打开设置': 'Open Settings',
	'环境检测日志已保存到：{0}': 'Environment check logs saved to: {0}',
	'无法导出环境检测日志：{0}': 'Could not export environment check logs: {0}',
	'可导出本次及此前重试的检测日志，反馈给开发者。': 'Export logs from this check and previous retries to share with the developer.',
	'评测辅助程序未能准备完成。首次准备已延长等待时间，Windows 会自动重试一次；如果仍失败，请检查工具链安装是否完整、日志中的目录是否可写，以及 Windows 安全中心是否有文件拦截记录，再重试。': 'The judging helper could not be prepared. First-time preparation has a longer timeout and retries once on Windows. If it still fails, check that the toolchain is fully installed, the logged directories are writable, and Windows Security has no file-blocking events, then retry.',
	'无法写入或运行检测文件。请将 IDE 和工具链放在当前用户可写的目录，检查 Windows 安全中心是否有文件拦截记录，再重试。': 'The check files could not be written or run. Move the IDE and toolchain to a directory writable by your user account, check Windows Security for file-blocking events, then retry.',
	'下载或连接失败。请检查网络连接及代理设置，恢复连接后重试；镜像不可用时可改用官方下载源。': 'Download or connection failed. Check your network connection and proxy settings, then retry. Use the official download source if the mirror is unavailable.',
	'编译环境未就绪。请在设置的“编译器”中检查 C++ 编译器和 clangd 路径；未安装时，在“工具”中执行“修复工具链”，然后重试。': 'The compiler environment is not ready. Check the C++ compiler and clangd paths under Compiler in Settings. If they are missing, run Repair Toolchain under Tools, then retry.',
	'编译器或系统头文件配置不完整。请在设置的“工具”中执行“修复工具链”，然后重新检测；使用自定义编译器时，也请检查其标准库是否完整。': 'The compiler or system headers are incomplete. Run Repair Toolchain under Tools in Settings, then check again. For a custom compiler, also check its standard library installation.',
	'检测程序等待超时。请等待工具链安装结束，确认没有其他任务占用大量资源，再重试；持续超时可导出日志反馈。': 'The check timed out. Wait for toolchain installation to finish and check that other tasks are not using excessive resources, then retry. Export the logs if timeouts persist.',
	'检测未通过。请展开本步骤查看具体错误，在设置的“工具”中运行“工具链诊断”或“修复工具链”；若仍失败，导出日志反馈给开发者。': 'The check failed. Expand this step for the error details, then run Toolchain Diagnostics or Repair Toolchain under Tools in Settings. Export the logs for the developer if it still fails.',
	'已在“{0}”中创建 .clangd。': 'Created .clangd in “{0}”.',
	'“{0}”尚未包含 OI 项目配置。要创建 .clangd 和 .clang-format 吗？': '“{0}” has no OI project configuration yet. Create .clangd and .clang-format?',

	'将左侧导航栏宽度缩小至标题栏高度。': 'Reduce the left navigation bar width to the title bar height.',
	'新建文件': 'New Files',
	'默认代码模板': 'Default Code Template',
	'尚未获取到代码格式化结果，请稍后重试。': 'Code formatting is not available yet. Please retry shortly.',
	'代码缩进': 'Code Indentation',
	'clang 类型提示': 'clang Type Hints',
	'无法完成开箱配置：{0}': 'Could not complete setup: {0}',
	'代码存放目录': 'Code Folder',
	'选择代码存放目录': 'Choose Code Folder',
	'选择一个文件夹存放代码，完成后将自动打开该目录。': 'Choose a folder for your code. It will open when setup finishes.',
	'已选目录': 'Selected Folder',
	'尚未选择目录。': 'No folder selected.',
	'请选择有效的本地目录。': 'Choose a valid local folder.',
	'无法选择代码存放目录：{0}': 'Could not choose the code folder: {0}',
	'模版配置': 'Template Setup',
	'Judger 新建 C++ 文件时会自动填入这份模版。': 'Judger automatically inserts this template into new C++ files.',
	'正在加载代码预览…': 'Loading code preview…',
	'重试预览': 'Retry Preview',
	'无法加载代码预览。': 'Could not load the code preview.',
	'无法加载代码预览：{0}': 'Could not load the code preview: {0}',
	'尚未获取到 clang 类型提示，请稍后重试。': 'clang type hints are not available yet. Please retry shortly.',
	'模版内容无效或过长。': 'The template is invalid or too long.',
	'当前字体': 'Current Font',
	'编译配置': 'Compiler Setup',
	'检查编译器、运行样例，并验证代码提示。': 'Check the compiler, run sample tests, and verify code completion.',
	'开箱配置步骤': 'Setup Steps',
	'运行 A+B 示例，检查命令行编译、Judger 样例测试与代码提示。': 'Run an A+B example to check command-line compilation, Judger sample tests, and code completion.',
	'完成环境检查后继续。': 'Complete the environment checks to continue.',
	'编辑配置': 'Editor Setup',
	'按你的习惯调整编辑体验。': 'Customize the editor to suit your preferences.',
	'保存与粘贴时自动整理代码格式。': 'Format code automatically when saving and pasting.',
	'在代码旁显示变量的推导类型。': 'Show inferred variable types alongside code.',
	'延迟后保存': 'Save after a delay',
	'切换编辑器时保存': 'Save when switching editors',
	'无法保存编辑配置：{0}': 'Could not save editor settings: {0}',
	'检查命令行 A+B 样例结果…': 'Checking command-line A+B sample results…',
	'检查 Judger 编译、运行与样例判题…': 'Checking Judger compilation, execution, and sample judging…',
	'命令行、Judger 与代码提示自测全部通过。': 'Command-line, Judger, and code completion self-tests passed.',
	'Judger 样例 {0}：输入 {1}，期望 {2}，实际 {3}，{4}': 'Judger sample {0}: input {1}, expected {2}, actual {3}, {4}',
	'Judger 自检失败：{0}': 'Judger self-test failed: {0}',
	'编译失败': 'Compilation failed',
	'错误答案未被正确识别': 'Wrong answers were not correctly rejected',
	'样例运行或判题失败': 'Sample execution or judging failed',
	'Judger 编译、样例通过与错误答案识别检查均通过。': 'Judger compilation, accepted samples, and wrong-answer rejection checks passed.',
	'通过': 'Passed',
	'类型提示': 'Type Hints',
	'颜色主题': 'Color Theme',
	'字号': 'Font Size',
	'将 ->、!=、<= 等符号组合显示为连字，需要字体支持。': 'Display symbol combinations such as ->, !=, and <= as ligatures. Requires font support.',
	'正在保存…': 'Saving…',
	'无法读取编译器的目标平台。': 'Cannot read the compiler target platform.',
	'无法更新代码提示配置：{0}': 'Could not update code completion settings: {0}',
	'环境配置': 'Environment Setup',
	'环境自测': 'Environment Self-test',
	'编译并运行 C++20 程序，检查 clangd 与系统头文件。': 'Compile and run a C++20 program, then check clangd and system headers.',
	'环境自测失败。': 'Environment self-test failed.',
	'开始配置': 'Start Setup',
	'待检查': 'Pending',
	'正在配置，请等待…': 'Setup in progress, please wait…',
	'已完成': 'Complete',
	'失败': 'Failed',
	'环境已就绪，自测通过。': 'Environment ready. Self-test passed.',
	'配置未完成。请展开失败步骤查看日志，然后重试。': 'Setup is incomplete. Expand the failed step for logs, then retry.',
	'环境配置与自测全部通过后才能完成。': 'All setup checks and the self-test must pass before finishing.',
	'已检测到可用环境，无需安装。': 'A usable environment was detected; installation is unnecessary.',
	'环境自测失败：{0}': 'Environment self-test failed: {0}',
	'无法读取编译器的系统头文件路径。': 'Cannot read the compiler system header paths.',
	'检查编译器与 clangd 版本…': 'Checking compiler and clangd versions…',
	'编译 C++20 测试程序…': 'Compiling the C++20 test program…',
	'运行测试程序并检查输出…': 'Running the test program and checking its output…',
	'测试程序的输出不符合预期。': 'The test program output is unexpected.',
	'检查 clangd 的 C++20 语法与系统头文件…': 'Checking C++20 syntax and system headers with clangd…',
	'编译、运行与代码提示自测全部通过。': 'Compilation, execution, and code completion self-tests passed.',
	'ShortestPath OJ 按分类导入': 'Import ShortestPath OJ Problems by Category',
	'在专题目录下添加 found/adv/chal/past 子目录，避免不同分类的题目路径冲突；已有绑定的解答文件保留原路径。': 'Add found/adv/chal/past subdirectories under the topic directory to avoid path conflicts between categories. Existing bound solutions keep their paths.',
	'Judger 默认提交方式': 'Judger Default Submission Method',
	'当原 OJ 提交和 VJudge 提交都可用时使用；单独 OJ 的自定义脚本不受影响。': 'Used when both original OJ and VJudge submission are available. Per-OJ custom scripts are unaffected.',
	'测试 VJudge URL': 'Test VJudge URL',
	'默认（所有 VJudge 映射 OJ）': 'Default (all VJudge-mapped OJs)',
	'Judger 自定义提交脚本': 'Judger Custom Submission Scripts',
	'请先启用 ShortestPath Judger 插件。': 'Enable ShortestPath Judger first.',
	'请输入有效的 OJ 名称。': 'Enter a valid OJ name.',
	'URL 必须使用 HTTP 或 HTTPS，并使用支持的占位符。': 'Use an HTTP or HTTPS URL with supported placeholders.',
	'已打开页面并执行脚本。': 'Opened the page and executed the script.',
	'已保存。': 'Saved.',
	'按 OJ 保存；点击 Judger 的填写提交表单按钮时执行。默认 VJudge 脚本只填写表单，最终提交由你确认。': 'Save a script per OJ and run it with the Judger Fill submission form button. The default VJudge script fills the form; you confirm the final submission.',
	'URL 支持 {oj}、{ojName}、{contestId}、{problemId}、{url}、{vjudgeUrl}。JavaScript 还支持 {code}、{language}、{fileName}；占位符替换为字符串字面量，不要额外加引号，例如 editor.setValue({code})。': 'URL placeholders: {oj}, {ojName}, {contestId}, {problemId}, {url}, {vjudgeUrl}. JavaScript also supports {code}, {language}, {fileName}. JavaScript placeholders become string literals: do not add quotes, e.g. editor.setValue({code}).',
	'提交页面 URL 模板': 'Submission URL template',
	'提交 JavaScript': 'Submission JavaScript',
	'测试参数': 'Test parameters',
	'比赛 ID': 'Contest ID',
	'题目 ID': 'Problem ID',
	'测试题目 URL': 'Test problem URL',
	'测试代码': 'Test code',
	'保存此 OJ': 'Save this OJ',
	'恢复默认脚本': 'Restore default script',
	'打开并执行': 'Open and run',
	'正在处理…': 'Working…',
	'配置提交脚本': 'Configure submission scripts',
	'按 OJ 配置提交页面 URL 和 JavaScript，点击 Judger 提交按钮时打开并填写表单。': 'Configure a submission URL and JavaScript per OJ, then fill the form using the Judger submission button.',

	'选择目录': 'Choose Folder',
	'配置': 'Configuration',
	'请选择有效的 C++ 版本和工作目录。': 'Choose a valid C++ version and workspace folder.',
	'编译环境尚未准备完成。请完成安装后重试。': 'The build environment is not ready. Finish installation and try again.',
	'准备环境需要确认，可能要求管理员权限。': 'Preparing the environment requires confirmation and may require administrator privileges.',
	'稍后配置': 'Set Up Later',
	'继续': 'Continue',
	'正在准备编译环境。': 'Preparing the Build Environment',
	'请保持此页面打开。准备完成后可继续配置。': 'Keep this page open. Continue with configuration once preparation finishes.',
	'重试': 'Retry',
	'安装进度': 'Installation Progress',
	'设置写入个人配置，不影响其他编辑器。': 'Settings are saved to your personal profile without affecting other editors.',
	'选择工作目录。': 'Choose a Workspace Folder',
	'我们会在此目录创建 .clangd，并在完成后直接打开它。': 'We will create .clangd in this folder and open it when setup finishes.',
	'工作目录': 'Workspace Folder',
	'已有 .clangd 不会被覆盖。': 'An existing .clangd file will be preserved.',
	'应用配置并打开工作目录': 'Apply Settings and Open Folder',
	'请选择工作目录。': 'Choose a workspace folder.',
	'正在准备编译环境…': 'Preparing the build environment…',
	'编译环境已准备就绪。点击“下一步”继续配置。': 'The build environment is ready. Click “Next” to continue.',
	'我们会按原有步骤准备编译环境，然后进入配置确认。': 'We will prepare the build environment, then confirm the configuration.',
	'下载源': 'Download Source',
	'我们会准备编译环境，并选择 C++ 语言版本，然后打开工作台。': 'We will prepare the build environment and select a C++ version, then open the workbench.',
	'选择默认的 C++ 语言版本。': 'Choose the default C++ language version.',
	'工具链': 'Toolchain',
	'环境准备': 'Environment Preparation',
	'确认配置': 'Confirm Configuration',
	'选择工作目录': 'Choose Workspace Folder',

	'初始配置': 'Initial Setup',
	'开箱配置': 'Initial Setup',
	'准备编译环境': 'Prepare Build Environment',
	'先检测并配置 g++ 与 clangd，环境准备完成后再继续设置 IDE 偏好。': 'Detect and configure g++ and clangd before continuing with IDE preferences.',
	'点击“开始准备”检测编译器和智能提示工具。': 'Click “Start Preparation” to detect the compiler and language server.',
	'如果需要下载工具链，安装会在终端中进行；完成后可再次点击检测。': 'If tools need to be downloaded, installation will run in a terminal. Check again when it finishes.',
	'开始准备': 'Start Preparation',
	'正在检测和准备编译环境…': 'Detecting and preparing the build environment…',
	'编译环境已准备完成。': 'The build environment is ready.',
	'编译环境尚未准备完成，请完成安装后再次检测。': 'The build environment is not ready yet. Finish the installation and check again.',
	'正在准备编译环境': 'Preparing Build Environment',
	'编译环境准备失败：{0}': 'Build environment preparation failed: {0}',
	'编译环境准备失败：安装程序以代码 {0} 退出。': 'Build environment preparation failed: the installer exited with code {0}.',
	'没有可用的编译环境安装程序。': 'No build environment installer is available.',
	'选择显示语言': 'Choose Display Language',
	'完成并重启': 'Finish and Restart',
	'配置已完成。你可以现在选择 IDE 显示语言；选择后会按正常流程重启。': 'Setup is complete. You can choose the IDE display language now; the normal restart flow will be used afterwards.',
	'编译环境尚未准备完成。请等待安装终端结束，然后重新打开开箱配置。': 'The build environment is not ready yet. Wait for the installer terminal to finish, then reopen Initial Setup.',
	'环境尚未准备完成，请完成安装后再次检测。': 'The environment is not ready yet. Finish the installation and check again.',
	'代码模板': 'Code Snippets',
	'自动格式化': 'Automatic Formatting',
	'Judger 设置': 'Judger Settings',
	'返回': 'Back',
	'切换后若未生效，请重新打开 IDE 窗口。': 'If the change does not take effect, reopen the IDE window.',
	'工具链诊断': 'Toolchain Diagnostics',
	'在线评测映射': 'Online Judge Mappings',
	'VJudge 映射': 'VJudge Mappings',
	'保存': 'Save',
	'删除': 'Remove',
	'新增映射': 'Add Mapping',
	'删除此映射': 'Remove Mapping',
	'已保存': 'Saved',
	'打开目录': 'Open Folder',
	'重新检测': 'Refresh',
	'重新探测编译器': 'Re-detect Compiler',
	'修复工具链': 'Repair Toolchain',
	'启用': 'Enable',
	'不指定': 'Ask Every Time',
	'运行': 'Run',
	'题目与文件': 'Problems and Files',
	'文件名': 'File Names',
	'映射': 'Mappings',
	'添加 OJ 规则': 'Add OJ Rule',
	'配置在线评测映射': 'Configure Online Judge Mappings',
	'配置 VJudge 映射': 'Configure VJudge Mappings',
	'打开详细设置': 'Open Detailed Settings',
	'上一步': 'Back',
	'下一步': 'Next',
	'开始': 'Start',
	'完成': 'Finish',
	'显示': 'Show',
	'隐藏': 'Hide',
	'关闭': 'Off',
	'默认': 'Default',
	'自定义': 'Custom',
	'基础风格': 'Base Style',
	'单行 if 语句': 'Single-line if Statements',
	'单行函数': 'Single-line Functions',
	'大括号位置': 'Brace Position',
	'模板声明换行': 'Template Declaration Wrapping',
	'指针星号位置': 'Pointer Alignment',
	'定义块间空行': 'Blank Lines Between Definitions',
	'C++ 语言标准': 'C++ Language Standard',
	'字体': 'Fonts',
	'主题': 'Theme',
	'编译': 'Compilation',
	'智能提示': 'IntelliSense',
	'文件': 'Files',
	'格式化': 'Formatting',
	'模板': 'Templates',
	'打开': 'Open',
	'移除': 'Remove'
	, '设置': 'Settings'
	, '搜索设置': 'Search Settings'
	, '全部': 'All'
	, '编辑器': 'Editor'
	, '编译器': 'Compiler'
	, '编辑行为': 'Editing Behavior'
	, '编译与运行': 'Compilation and Execution'
	, '提交与评测': 'Submission and Judging'
	, '应用管理': 'Application Management'
	, '内置浏览器': 'Integrated Browser'
	, '工作台': 'Workbench'
	, 'Timeline 视图': 'Timeline View'
	, '在 Explorer 中显示文件时间线，可查看 Git 提交和本地历史记录。': 'Show file timelines in Explorer, including Git commits and local history.'
	, '在 AtCoder 页面启用 Better 浏览增强。更改后刷新已有页面；详细选项在页面的 Better 设置中调整。': 'Enable Better enhancements on AtCoder pages. Refresh existing pages after changing this setting; adjust detailed options in the page’s Better settings.'
	, '在 Codeforces 页面启用 Better 浏览增强。更改后刷新已有页面；详细选项在页面的 Better 设置中调整。': 'Enable Better enhancements on Codeforces pages. Refresh existing pages after changing this setting; adjust detailed options in the page’s Better settings.'
	, '代码片段': 'Code Snippets'
	, 'C++ 与 clangd': 'C++ and clangd'
	, '外观': 'Appearance'
	, '外观与保存': 'Appearance and Save'
	, '工具': 'Tools'
	, '只保留竞赛编程常用选项。更改会自动保存；其他设置可在高级设置中调整。': 'Only commonly used competitive-programming options are shown here. Changes save automatically; adjust other settings in Advanced Settings.'
	, '仅可从检测到的系统等宽字体中选择，不支持手动输入。': 'Choose only from detected system monospaced fonts; manual input is not supported.'
	, '正在读取系统字体…': 'Reading system fonts…'
	, '正在读取系统字体，请稍候。': 'Reading system fonts. Please wait.'
	, '回退字体': 'Fallback Fonts'
	, '字形缺失时按顺序回退；可选择非等宽中文或 Emoji 字体。': 'Fonts fall back in order for missing glyphs. Non-monospaced CJK and Emoji fonts are allowed.'
	, '添加回退字体': 'Add Fallback Font'
	, '启用字体连字': 'Enable Font Ligatures'
	, '字体大小': 'Font Size'
	, '新建文件默认语言': 'Default Language for New Files'
	, '从 New Tab 新建文件时默认使用的语言。': 'The default language when creating a file from New Tab.'
	, '启用自动格式化': 'Enable Automatic Formatting'
	, '同时控制保存时格式化和粘贴时格式化。': 'Controls formatting on both save and paste.'
	, '自动格式化规则': 'Automatic Formatting Rules'
	, '配置 IDE 共用的全局 .clang-format。': 'Configure the global .clang-format shared by the IDE.'
	, '配置格式化规则': 'Configure Formatting Rules'
	, 'C++ 版本': 'C++ Version'
	, 'ShortestPath OJ 提交语言': 'ShortestPath OJ Submission Language'
	, '“每次询问”会在 C++ 提交前选择 C++14 或 C++20。': '“Ask Every Time” lets you choose C++14 or C++20 before each C++ submission.'
	, '每次询问': 'Ask Every Time'
	, '编译选项': 'Compiler Options'
	, '同时应用到 Judger 和 C/C++ Compile Run。': 'Applied to both Judger and C/C++ Compile Run.'
	, 'clangd 变量类型提示': 'clangd Variable Type Hints'
	, '在 auto 等推断变量后显示类型；此开关使用 VS Code 的内嵌提示设置。': 'Show inferred types after variables such as auto; this uses VS Code’s inlay-hint setting.'
	, '自动清理生成文件': 'Automatically Clean Generated Files'
	, '同时作用于 Judger 和 C/C++ Compile Run。': 'Applies to both Judger and C/C++ Compile Run.'
	, '生成文件保留时间': 'Generated File Retention'
	, '程序运行结束后自动删除 exe。单位：秒；0 表示立即删除。': 'Automatically delete executables after a program finishes. Unit: seconds; 0 deletes immediately.'
	, '同步系统主题': 'Follow System Theme'
	, '现代界面': 'Modern UI'
	, '启用 Workbench › Experimental: Modern UI，使用浮动面板和更新后的工作台样式。': 'Enable Workbench › Experimental: Modern UI for floating panels and an updated workbench style.'
	, '延迟后自动保存': 'Auto Save after Delay'
	, '自动保存': 'Auto Save'
	, '已自动保存': 'Saved automatically'
	, '自动保存：': 'Auto Save: '
	, '切换焦点时保存': 'Save on Focus Change'
	, '切换窗口时保存': 'Save on Window Change'
	, '使用插件市场': 'Use Extension Marketplace'
	, '开启后显示扩展入口，并使用 Open VSX 插件市场。': 'Show the Extensions entry and use the Open VSX extension marketplace.'
	, '检查编译环境并配置编辑器、模版和代码存放目录。': 'Check the build environment and configure the editor, template, and code folder.'
	, '打开引导': 'Open Guide'
	, '配置 C++ 用户代码片段。': 'Configure C++ user code snippets.'
	, '配置代码模板': 'Configure Code Snippets'
	, '配置题目下载、Judge、VJudge 与 Judger 编译运行行为。': 'Configure problem downloading, Judge, VJudge, and Judger compile-and-run behavior.'
	, '配置 Judger': 'Configure Judger'
	, 'ShortestPath IDE 更新': 'ShortestPath IDE Updates'
	, '立即检查新版本，并在可用时打开下载页面。': 'Check for a new version now and open the download page when one is available.'
	, '检查更新': 'Check for Updates'
	, '正在检查更新…': 'Checking for updates…'
	, '当前已是 ShortestPath IDE 最新版本（{0}）。': 'ShortestPath IDE is up to date ({0}).'
	, '发现 ShortestPath IDE 新版本（{0}），请查看更新窗口。': 'A new ShortestPath IDE version is available ({0}). See the update window.'
	, '检查更新失败，请稍后重试。': 'Update check failed. Please try again later.'
	, '检查更新失败：{0}': 'Update check failed: {0}'
	, '更新检查命令未返回结果，可能是扩展尚未激活。': 'The update command returned no result. The extension may not be active yet.'
	, '未返回具体原因。': 'No specific reason was provided.'
	, '启用 Error Lens，高亮错误行。': 'Enable Error Lens to highlight lines with errors.'
	, '检查 Judger、Compile Run、clangd 与编译器是否可用且配置一致。': 'Check whether Judger, Compile Run, clangd, and the compiler are available and configured consistently.'
	, '打开诊断页': 'Open Diagnostics'
	, '没有匹配的设置。': 'No matching settings.'
	, '高级设置': 'Advanced Settings'
	, '只保留竞赛编程常用选项。更改会自动保存；其他设置可在{0}中调整。': 'Only commonly used competitive-programming options are shown here. Changes save automatically; adjust other settings in {0}.'
	, '请先打开一个本地文件夹，再初始化 OI 项目配置。': 'Open a local folder before initializing OI project configuration.'
	, '“{0}”的 OI 项目配置已补全。': 'Completed the OI project configuration in “{0}”.'
	, '“{0}”的 OI 项目配置不完整。要补全 .clangd 和 .clang-format 吗？': '“{0}” does not have a complete OI project configuration. Complete .clangd and .clang-format?'
	, '初始化 OI 配置': 'Initialize OI Configuration'
	, '暂不初始化': 'Not Now'
	, 'ShortestPath 所处运行路径包含空格，可能出现意外错误，开发者不会处理因包含空格而导致的 bug。': 'The ShortestPath runtime path contains spaces, which may cause unexpected errors. Bugs caused by spaces in the path will not be handled.'
	, 'ShortestPath IDE will show the first-run setup after restart.': 'ShortestPath IDE will show the first-run setup after restart.'
	, 'Restart Now': 'Restart Now'
	, '正在进入工具链修复。请在开箱页继续，ShortestPath IDE 会重新下载缺失的组件。': 'Starting toolchain repair. Continue in the setup window; ShortestPath IDE will download missing components again.'
	, '未检测到 Homebrew GCC，当前将使用 Apple Clang（g++ 兼容包装器）。它可以编译代码，但为保持竞赛环境一致，建议执行“修复工具链”安装 Homebrew GCC。': 'Homebrew GCC was not found, so Apple Clang (a g++ compatibility wrapper) will be used. It can compile code, but installing Homebrew GCC with “Repair Toolchain” is recommended for a consistent competitive-programming environment.'
	, '继续使用 Apple Clang': 'Continue with Apple Clang'
	, '未检测到 {0}。{1}。安装命令会在集成终端中运行，可能需要管理员权限。': '{0} was not found. {1}. The install command will run in the integrated terminal and may require administrator privileges.'
	, '和': 'and'
	, '安装并修复': 'Install and Repair'
	, '暂不处理': 'Not Now'
	, '“{0}”不能为空。': '“{0}” is required.'
	, '“{0}”重复。': '“{0}” is duplicated.'
	, '域名（键）': 'Host (key)'
	, 'OJ 代号': 'OJ abbreviation'
	, 'OJ 名称': 'OJ name'
	, '比赛 ID 正则': 'Contest ID regular expression'
	, '题目 ID 正则': 'Problem ID regular expression'
	, 'VJudge OJ 名称（键）': 'VJudge OJ name (key)'
	, '原题 URL 模板': 'Original problem URL template'
	, '可用 {contestId}、{problemId}': 'Available: {contestId}, {problemId}'
	, '题号正则': 'Problem ID regular expression'
	, '组合题号格式': 'Composite problem ID format'
	, 'VJudge URL 名称覆盖': 'VJudge URL name override'
	, '显示语言': 'Display Language'
	, '选择 ShortestPath IDE 的显示语言。': 'Choose the display language for ShortestPath IDE.'
	, '当前：': 'Current: '
	, '中文（简体）': 'Chinese (Simplified)'
	, '。选择后将按 VS Code 的正常流程确认并重启。': '. After selection, VS Code will confirm the change and restart normally.'
	, '选择后将按 VS Code 的正常流程确认并重启。': 'After selection, VS Code will confirm the change and restart normally.'
	, '切换显示语言': 'Change Display Language'
	, 'ShortestPath IDE 设置': 'ShortestPath IDE Settings'
	, '未找到可配置代码片段的语言。': 'No language with configurable snippets was found.'
	, '请先打开一个工作目录，再配置自动格式化。': 'Open a workspace folder before configuring automatic formatting.'
	, '文件名模板覆盖必须是一个 JSON 对象，OJ 简称为键、模板字符串为值。': 'File name template overrides must be a JSON object whose keys are OJ abbreviations and whose values are template strings.'
	, '以条目方式配置；留空的可选字段不会写入。正则请使用捕获组表示比赛和题目 ID。': 'Configure entries individually. Empty optional fields are omitted. Use capture groups in regular expressions for contest and problem IDs.'
	, '更改会自动保存。编译器与编译选项请在 ShortestPath IDE 主设置页统一修改。': 'Changes are saved automatically. Change the compiler and compiler options in the main ShortestPath IDE settings page.'
	, '单个测试点超时（毫秒）': 'Per-test timeout (ms)'
	, '编译成功时隐藏 stderr': 'Hide stderr after successful compilation'
	, 'C++ 编译器（Judger）': 'C++ Compiler (Judger)'
	, 'C/C++ Compile Run 编译器': 'C/C++ Compile Run Compiler'
	, '与 Judger 使用相同编译器。': 'Uses the same compiler as Judger.'
	, '当前：{0}{1}': 'Current: {0}{1}'
	, '；Judger：{0}': '; Judger: {0}'
	, 'Judger 与 Compile Run 一致：{0}': 'Judger and Compile Run match: {0}'
	, 'Judger：{0}；Compile Run：{1}': 'Judger: {0}; Compile Run: {1}'
	, '未配置': 'Not configured'
	, '已允许 Homebrew GCC 的所有稳定链接路径。': 'All stable Homebrew GCC link paths are allowed.'
	, '已指向 {0}': 'Points to {0}'
	, 'clangd 未配置与当前 C++ 编译器匹配的 --query-driver。': 'clangd has no --query-driver matching the current C++ compiler.'
	, 'clangd 系统头文件': 'clangd System Headers'
	, '请先打开一个 C/C++ 源文件，再重新检测。诊断会使用当前 clangd 默认编译参数，并保留项目配置优先。': 'Open a C/C++ source file and detect again. The diagnostic uses the current clangd fallback flags while respecting project configuration.'
	, 'clangd 无法解析 <bits/stdc++.h>。请检查 clangd 的默认编译参数、编译器路径及项目配置。': 'clangd cannot parse <bits/stdc++.h>. Check its fallback flags, compiler path, and project configuration.'
	, 'clangd 未能完成当前 C++ 文件的检查。请检查源文件诊断、默认编译参数及项目配置。': 'clangd could not finish checking the current C++ file. Check its diagnostics, fallback flags, and project configuration.'
	, 'clangd 未配置或路径不存在，无法检查系统头文件。': 'clangd is not configured or its path does not exist, so system headers cannot be checked.'
	, '无法运行检查：{0}': 'Unable to run the check: {0}'
	, '未配置路径。': 'Path is not configured.'
	, '找不到文件：{0}': 'File not found: {0}'
	, '检测到 Apple Clang 的 g++ 兼容包装器；可以使用，但推荐安装 Homebrew GCC 以保持竞赛环境一致。': 'An Apple Clang g++ compatibility wrapper was detected. It works, but Homebrew GCC is recommended for a consistent competitive-programming environment.'
	, '可执行文件可正常启动。': 'The executable starts normally.'
	, '步骤': 'Steps'
	, '接下来你将依次配置': 'You will configure the following'
	, '代码字体、字号与连字': 'Code font, size, and ligatures'
	, '界面主题': 'Color theme'
	, '默认 C++ 语言版本': 'Default C++ language version'
	, '生成文件自动清理': 'Automatic generated-file cleanup'
	, 'Judger 题目文件命名': 'Judger problem file naming'
	, '实时预览': 'Live preview'
	, '主要字体': 'Primary Font'
	, '从检测到的系统等宽字体中选择。': 'Choose from detected system monospaced fonts.'

	, '跟随系统主题': 'Follow System Theme'
	, '开启后随系统亮暗自动切换。': 'Automatically switch with the system light/dark appearance.'
	, 'C++ 语言版本': 'C++ Language Version'
	, '由版本自动生成，可在设置页微调。': 'Generated from the version; fine-tune it in Settings.'
	, '编译命令预览': 'Compile Command Preview'
	, '编译成功 ✓  main': 'Compilation succeeded ✓  main'
	, '显示变量类型提示': 'Show Variable Type Hints'
	, '实时效果': 'Live Effect'
	, '保留时间（秒）': 'Retention Time (seconds)'
	, '生成文件保留多少秒后自动删除。': 'How many seconds generated files are kept before deletion.'
	, '运行后': 'After Run'
	, '源码，已保留': 'Source, retained'
	, '秒后删除': ' seconds until deletion'
	, '忽略运行时 stderr': 'Ignore stderr at runtime'
	, '新导入题目的默认语言': 'Default language for imported problems'
	, '不指定时每次导入询问。': 'Ask on every import when unspecified.'
	, '测试数据与可执行文件目录': 'Test data and executable directory'
	, '将 .cph 元数据集中到工作目录根目录': 'Store .cph metadata in the workspace root'
	, '新题文件名包含导入序号': 'Include import index in new problem file names'
	, '打开关联题目文件时自动显示 Judge': 'Show Judge when opening a linked problem file'
	, '默认定义 ONLINE_JUDGE 宏': 'Define the ONLINE_JUDGE macro by default'
	, '文件名模板': 'File name template'
	, '选择预设；仅选择“自定义”后才能手动输入。': 'Choose a preset; manual input is available only for “Custom”.'
	, '命名效果示例': 'Naming preview'
	, 'ShortestPath 推荐：<OJ 名称>/<比赛 ID>/<题目编号>': 'ShortestPath recommended: <OJ name>/<contest ID>/<problem ID>'
	, '<OJ 简称>/<比赛 ID>/<题目编号>_<题目名>': '<OJ abbreviation>/<contest ID>/<problem ID>_<problem name>'
	, '<比赛 ID>_<题目编号>_<题目名>': '<contest ID>_<problem ID>_<problem name>'
	, '以 Codeforces 第 2078 场 A 题、C++ 为例；实时预览上方通用模板。': 'Example: Codeforces Round 2078 Problem A in C++; the general template is previewed above.'
	, '可用 OJ 简称：': 'Available OJ abbreviations: '
	, '未解析到，请在在线评测映射中添加': 'None detected; add them in Online Judge Mappings'
	, 'AtCoder 使用短文件名': 'Use short file names for AtCoder'
	, 'Codeforces 使用短文件名': 'Use short file names for Codeforces'
	, '洛谷使用短文件名': 'Use short file names for Luogu'
	, '题面': 'Problem Statement'
	, '在浏览器中自动显示题目': 'Show problems automatically in the browser'
	, '默认题面来源': 'Default Problem Source'
	, '可在“在线评测映射”中为单个 OJ 覆盖。': 'Override this for individual OJs in Online Judge Mappings.'
	, '原 OJ': 'Original OJ'
	, '文件名模板覆盖': 'File name template overrides'
	, '为不同 OJ 设置专用模板，匹配时优先于通用模板。': 'Set a template for each OJ; matching templates take priority over the global one.'
	, 'VJudge URL 后缀': 'VJudge URL suffix'
	, '在浏览器中显示题目': 'Show problems in the browser'
	, '检查 Judger、Compile Run 与 clangd 的实际可执行文件、版本及配置是否一致。黄色表示可继续使用但建议修复，红色表示当前环境无法正常工作。': 'Check whether Judger, Compile Run, and clangd use consistent executables, versions, and configuration. Yellow means usable but recommended to fix; red means the environment cannot work correctly.'
	, '代码字体': 'Code Font'
	, '选择适合长时间阅读的主要等宽字体，并用回退字体补齐缺失字形。': 'Choose a primary monospaced font for long reading and fallback fonts for missing glyphs.'
	, '选择一个你看着顺眼的主题，选择后立即应用到整个 IDE。': 'Choose a theme you like. It is applied to the entire IDE immediately.'
	, '保存或粘贴代码时自动格式化，保持代码风格一致。': 'Format code automatically on save or paste to keep its style consistent.'
	, '全部就绪 🎉': 'All Set 🎉'
	, '你的偏好已保存并实时生效。随时可以在设置页或命令面板重新打开本向导。': 'Your preferences have been saved and applied. You can reopen this guide from Settings or the Command Palette at any time.'
	, '当前字体不是等宽字体，请选择': 'The current font is not monospaced. Please choose one.'
	, '正在检测系统等宽字体…': 'Detecting system monospaced fonts…'
	, '当前字体不支持连字，无法启用。': 'The current font does not support ligatures and cannot be enabled.'
	, '题面来源': 'Problem Source'
	, '留空时使用 Judger 设置中的默认题面来源。': 'Leave blank to use the default problem source from Judger Settings.'
	, '使用默认值': 'Use Default'
	, '不显示': 'Do Not Show'
	, '无法运行：{0}': 'Unable to run: {0}'
	, '已安装（{0}）。': 'Installed ({0}).'
	, '未知版本': 'Unknown version'
	, '未安装或未随应用打包。': 'Not installed or not bundled with the application.'
	, '当前已是最新版本。': 'You are up to date.'
	, '发现新版本，请查看更新窗口。': 'A new version is available. See the update window.'
	, '浏览器分栏比例（10–90）': 'Browser split ratio (10–90)'
	, '可为每个 OJ 设置题面来源。': 'Configure the problem source for each OJ.'
	, '用几步配置好你的竞赛编程环境偏好。所有改动都会实时生效，随时可以返回调整。': 'Configure your competitive-programming preferences in a few steps. Changes take effect immediately, and you can return at any time.'
	, '① 代码字体、字号与连字': '① Code font, size, and ligatures'
	, '② 界面主题': '② Color theme'
	, '③ 默认 C++ 语言版本': '③ Default C++ language version'
	, '④ clangd 变量类型提示': '④ clangd variable type hints'
	, '⑤ 生成文件自动清理': '⑤ Automatic generated-file cleanup'
	, '⑥ 自动保存': '⑥ Auto Save'
	, '⑦ 自动格式化': '⑦ Automatic formatting'
	, '⑧ Judger 题目文件命名': '⑧ Judger problem file naming'
	, '⑨ 代码模板': '⑨ Code snippets'
	, '1 / 9 · 字体': '1 / 9 · Fonts'
	, '2 / 9 · 主题': '2 / 9 · Theme'
	, '3 / 9 · 编译': '3 / 9 · Compilation'
	, '4 / 9 · 智能提示': '4 / 9 · IntelliSense'
	, '5 / 9 · 文件': '5 / 9 · Files'
	, '6 / 9 · 保存': '6 / 9 · Saving'
	, '7 / 9 · 格式化': '7 / 9 · Formatting'
	, '8 / 9 · Judger': '8 / 9 · Judger'
	, '9 / 9 · 模板': '9 / 9 · Snippets'
	, '配置会实时保存到 IDE 数据目录下的全局': 'Settings are saved immediately to the global configuration in the IDE data directory:'
	, '，并可选择同时启用保存和粘贴时格式化。': ', with optional formatting on save and paste.'
	, '同时开启保存时格式化和粘贴时格式化。': 'Enable formatting on both save and paste.'
	, '通用': 'General'
	, '基础风格（BasedOnStyle）': 'Base Style (BasedOnStyle)'
	, '作为其他规则未覆盖部分的基准；下面的选项会覆盖它。': 'The baseline for rules not covered elsewhere; the options below override it.'
	, 'Google（Google C++ 风格）': 'Google (Google C++ style)'
	, 'LLVM（LLVM 默认风格）': 'LLVM (LLVM default style)'
	, 'Chromium（Chromium 项目风格）': 'Chromium (Chromium project style)'
	, 'Mozilla（Mozilla 项目风格）': 'Mozilla (Mozilla project style)'
	, 'WebKit（WebKit 项目风格）': 'WebKit (WebKit project style)'
	, '行为': 'Behavior'
	, '控制短小 if / else 是否可以保持在同一行。': 'Controls whether short if / else statements may remain on one line.'
	, 'Never（始终换行）': 'Never (always wrap)'
	, 'WithoutElse（仅无 else 时允许）': 'WithoutElse (only without else)'
	, 'OnlyFirstIf（仅 if-else 链的第一个 if）': 'OnlyFirstIf (only the first if in an if-else chain)'
	, 'AllIfsAndElse（if 与 else 都允许）': 'AllIfsAndElse (allow both if and else)'
	, '允许单行循环': 'Allow Short Loops on a Single Line'
	, '如': 'For example,'
	, '不强制拆成多行。': 'does not have to be split across lines.'
	, '允许': 'Allow'
	, '允许单行代码块': 'Allow Short Blocks on a Single Line'
	, '控制短小函数是否保持为一行。': 'Controls whether short functions may remain on one line.'
	, 'None（所有函数拆行）': 'None (split all functions)'
	, 'InlineOnly（仅 inline 函数）': 'InlineOnly (inline functions only)'
	, 'Empty（仅空函数）': 'Empty (empty functions only)'
	, 'Inline（允许 inline 函数）': 'Inline (allow inline functions)'
	, 'All（所有短函数都允许）': 'All (allow every short function)'
	, '行长与缩进': 'Line Length and Indentation'
	, '最大行长（ColumnLimit）': 'Maximum Line Length (ColumnLimit)'
	, '超过该长度时 clang-format 会尝试换行；0 表示不限行长。': 'clang-format tries to wrap lines beyond this length; 0 means unlimited.'
	, '缩进宽度（IndentWidth）': 'Indent Width (IndentWidth)'
	, '每一级缩进使用的空格数。': 'Number of spaces used for each indentation level.'
	, '制表符宽度（TabWidth）': 'Tab Width (TabWidth)'
	, 'Tab 显示或等效为多少个空格。': 'Number of spaces displayed or represented by a tab.'
	, 'Tab 使用方式（UseTab）': 'Tab Usage (UseTab)'
	, '控制缩进时是否实际写入 Tab 字符。': 'Controls whether indentation writes tab characters.'
	, 'Never（始终使用空格）': 'Never (always use spaces)'
	, 'ForIndentation（仅基础缩进使用 Tab）': 'ForIndentation (tabs for indentation only)'
	, 'ForContinuationAndIndentation（缩进和续行都使用 Tab）': 'ForContinuationAndIndentation (tabs for indentation and continuation)'
	, 'Always（尽可能使用 Tab）': 'Always (use tabs whenever possible)'
	, '访问修饰符缩进（AccessModifierOffset）': 'Access Modifier Indent (AccessModifierOffset)'
	, 'public / private / protected 相对类成员的缩进偏移；负数表示向左。': 'Indent offset of public / private / protected relative to class members; negative values shift left.'
	, '大括号、指针与代码块': 'Braces, Pointers, and Blocks'
	, '大括号位置（BreakBeforeBraces）': 'Brace Position (BreakBeforeBraces)'
	, '控制函数、类、if 等代码块的左大括号是否另起一行。': 'Controls whether opening braces for functions, classes, if blocks, and similar constructs start on a new line.'
	, 'Attach（左大括号不换行）': 'Attach (keep opening braces on the same line)'
	, 'Linux（函数、命名空间和类定义换行）': 'Linux (wrap functions, namespaces, and class definitions)'
	, 'Mozilla（枚举、函数和类/结构体定义换行）': 'Mozilla (wrap enums, functions, and class/struct definitions)'
	, 'Stroustrup（函数、else 和 catch 换行）': 'Stroustrup (wrap functions, else, and catch)'
	, 'Allman（所有左大括号换行）': 'Allman (wrap every opening brace)'
	, 'Whitesmiths（大括号换行并额外缩进）': 'Whitesmiths (wrap and indent braces)'
	, 'GNU（GNU 风格）': 'GNU (GNU style)'
	, 'WebKit（函数定义左大括号换行）': 'WebKit (wrap opening braces for function definitions)'
	, 'Custom（使用 BraceWrapping 的细分规则）': 'Custom (use detailed BraceWrapping rules)'
	, '模板声明换行（AlwaysBreakTemplateDeclarations）': 'Template Declaration Wrapping (AlwaysBreakTemplateDeclarations)'
	, '控制': 'Controls whether'
	, '与后续声明是否分为两行。': 'and the following declaration are split across lines.'
	, 'No（尽量不换行）': 'No (avoid wrapping)'
	, 'Yes（始终换行）': 'Yes (always wrap)'
	, 'MultiLine（仅后续声明本身多行时换行）': 'MultiLine (wrap only when the following declaration is multiline)'
	, '指针星号位置（PointerAlignment）': 'Pointer Alignment (PointerAlignment)'
	, '靠近类型、变量名，还是两者之间。': 'Places the asterisk next to the type, the variable name, or between them.'
	, '行尾注释前空格（SpacesBeforeTrailingComments）': 'Spaces Before Trailing Comments (SpacesBeforeTrailingComments)'
	, '中注释前的空格数。': 'controls the number of spaces before the comment.'
	, '定义块间空行（SeparateDefinitionBlocks）': 'Blank Lines Between Definition Blocks (SeparateDefinitionBlocks)'
	, '控制相邻函数、类等定义之间是否插入空行。': 'Controls whether blank lines are inserted between adjacent functions, classes, and other definitions.'
	, 'Leave（保留原有空行）': 'Leave (preserve existing blank lines)'
	, 'Never（不额外插入空行）': 'Never (do not insert blank lines)'
	, 'Always（相邻定义之间始终插入空行）': 'Always (insert blank lines between adjacent definitions)'
	, 'C++ 语言标准（Standard）': 'C++ Language Standard (Standard)'
	, '用于判断可使用的语法和格式化规则。': 'Determines the available syntax and formatting rules.'
	, 'Auto（自动判断）': 'Auto (detect automatically)'
	, 'Latest（使用最新支持标准）': 'Latest (use the latest supported standard)'
	, '打开 .clang-format': 'Open .clang-format'
	, '字形缺失时按顺序回退，可选择中文 / Emoji 等字体。': 'Fallback in order for missing glyphs; CJK and Emoji fonts are supported.'
	, '选择默认编译使用的 C++ 标准，会同步应用到 Judger 与编译运行。': 'Choose the default C++ standard used by both Judger and Compile Run.'
	, '编译成功 ✓ main': 'Compilation succeeded ✓ main'
	, '在': 'Show the inferred type after'
	, '等推断变量后显示推断出的类型。': 'and other inferred variables.'
	, '程序运行结束后自动删除生成的可执行文件，保持目录干净。': 'Delete generated executables after the program exits to keep the folder clean.'
	, '按你的习惯选择保存时机，避免忘记保存。': 'Choose when files are saved to avoid losing changes.'
	, '状态栏效果': 'Status Bar Preview'
	, '● 未保存 · 需手动保存（Cmd+S）': '● Unsaved · Save manually (Cmd+S)'
	, '同时在保存和粘贴时格式化代码。': 'Format code on both save and paste.'
	, '详细设置': 'Detailed Settings'
	, '配置 .clang-format 的代码风格与缩进规则。': 'Configure code style and indentation rules in .clang-format.'
	, '导入题目时按在线评测、比赛和题号自动组织文件。': 'Organize imported problems by online judge, contest, and problem ID.'
	, '启用自定义文件名': 'Enable Custom File Names'
	, '关闭后 Judger 使用其默认命名；开启后使用 ShortestPath IDE 的推荐模板。': 'When disabled, Judger uses its default naming. When enabled, it uses the ShortestPath IDE template.'
	, '自定义占位符': 'Template Placeholders'
	, 'OJ 简称，': 'OJ abbreviation, '
	, 'OJ 全称，': 'OJ name, '
	, '比赛 ID，': 'contest ID, '
	, '题号，': 'problem ID, '
	, '题名简写，': 'problem slug, '
	, '题名，': 'problem name, '
	, '导入序号，': 'import index, '
	, '分组，': 'group, '
	, '链接，': 'URL, '
	, '扩展名，': 'extension, '
	, '语言。': 'language.'
	, '按 OJ 简称设置专用模板；匹配时优先于上方的通用模板。': 'Set templates by OJ abbreviation; matching templates override the global template above.'
	, '按 OJ 配置文件名模板、覆盖规则及其他 Judger 行为。': 'Configure per-OJ file-name templates, overrides, and other Judger behavior.'
	, '打开 Judger 设置': 'Open Judger Settings'
	, '配置 C++ 用户代码片段，写题时一键插入常用代码。': 'Configure C++ user snippets for quickly inserting common code.'
	, '打开独立的代码模板配置页，可定义多个语言的片段。': 'Open the dedicated snippet editor to define snippets for multiple languages.'
	, '示例模板': 'Example Snippet'
	, '// 输入 cpp 回车：': '// Type cpp and press Enter:'
	, '字体：': 'Font: '
	, '主题：': 'Theme: '
	, 'C++ 版本：': 'C++ Version: '
	, '变量类型提示：': 'Variable Type Hints: '
	, '自动清理：': 'Automatic Cleanup: '
	, '自动格式化：': 'Automatic Formatting: '
	, 'Judger 文件名：': 'Judger File Names: '
	, '正在检测': 'Detecting'
	, '例如：知乎、猫猫图片': 'For example: Zhihu or cat pictures'
	, '设置分类': 'Settings Categories'
	, '编译与语言': 'Compilers and Languages'
	, '评测与提交': 'Judging and Submissions'
	, '文件清理': 'File Cleanup'
	, '首页': 'Home'
	, '扩展': 'Extensions'
	, '工具与诊断': 'Tools and Diagnostics'
	, '关于与帮助': 'About and Help'
	, '搜索结果': 'Search Results'
	, '当前代码字体不是等宽字体，请选择': 'The current code font is not monospaced. Choose another font.'
	, '编辑语言': 'Language'
	, '模板列表': 'Snippet List'
	, '更改会自动保存。输入触发前缀，可在 C++ 文件中展开模板。': 'Changes save automatically. Type a prefix in a C++ file to expand a snippet.'
	, '无法保存模板：{0}': 'Could not save the snippet: {0}'
	, '更改会自动保存到当前编辑语言对应的用户片段文件。输入触发前缀后，可在相应语言文件中使用补全展开模板。': 'Changes are saved automatically to the user snippet file for the selected language. Type a prefix to expand the snippet through completions.'
	, '删除模板': 'Delete Snippet'
	, '打开 JSON': 'Open JSON'
	, '新建模板': 'New Snippet'
	, '还没有模板。点击左侧 ＋ 新建一个。': 'No snippets yet. Select ＋ on the left to create one.'
	, '{oj} OJ 简称；{ojName} OJ 全称；{contestId} 比赛 ID；{problemId} 题号；{slug} 题名简写；{name} 题名；{index} 导入序号；{group} 分组；{url} 链接；{ext} 扩展名；{lang} 语言。': '{oj} OJ abbreviation; {ojName} OJ name; {contestId} contest ID; {problemId} problem ID; {slug} problem slug; {name} problem name; {index} import index; {group} group; {url} URL; {ext} extension; {lang} language.'
	, '例如：{oj}/{contestId}/{problemId}_{slug}.{ext}': 'For example: {oj}/{contestId}/{problemId}_{slug}.{ext}'
	, 'OJ 简称': 'OJ abbreviation'
	, 'ShortestPath Judger': 'ShortestPath Judger'
	, 'clangd 扩展': 'clangd Extension'
	, '未发现可用的系统等宽字体，无法选择主要字体。': 'No system monospaced fonts are available, so a primary font cannot be selected.'
	, '已保留': 'Retained'
	, '✓ 已自动保存 · 延迟后': '✓ Saved automatically · After delay'
	, '✓ 已自动保存 · 切换焦点时': '✓ Saved automatically · On focus change'
	, '✓ 已自动保存 · 切换窗口时': '✓ Saved automatically · On window change'
	, '编辑器默认': 'Editor default'
	, '延迟后': 'After delay'
	, '切换焦点时': 'On focus change'
	, '切换窗口时': 'On window change'
	, '自定义命名': 'Custom naming'
	, 'Judger 默认命名': 'Judger default naming'
	, '（未设置）': '(not set)'
	, 'Judger 文件名模板覆盖必须是一个 JSON 对象，OJ 简称为键、模板字符串为值。': 'Judger file-name template overrides must be a JSON object whose keys are OJ abbreviations and whose values are template strings.'
	, '无法打开放松源：{0}': 'Could not open the relax source: {0}'
	, '无法读取 {0}.json。请检查 JSON 格式。': 'Could not read {0}.json. Check its JSON syntax.'
	, '确定删除模板“{0}”吗？删除后会立即保存到 {1}.json。': 'Delete snippet “{0}”? The change will be saved to {1}.json immediately.'
	, '未命名模板': 'Untitled Snippet'
	, 'Open VSX 是独立的第三方插件市场。其内容不由 ShortestPath IDE 审核、担保或提供支持；安装第三方扩展可能执行代码并访问你的工作区数据。': 'Open VSX is an independent third-party extension marketplace. Its content is not reviewed, guaranteed, or supported by ShortestPath IDE; third-party extensions may execute code and access workspace data.'
	, '启用后，你需要自行判断扩展的来源、权限、安全性与许可证，并承担相应风险。': 'After enabling it, you are responsible for evaluating each extension\'s source, permissions, security, and license.'
	, '我已了解并启用': 'I Understand and Enable'
	, 'ShortestPath IDE 已配置为使用便携工具链。': 'ShortestPath IDE is configured to use its portable toolchain.'
	, '预设已保存，但一个或多个编译器尚未安装。请完成终端安装，然后再次运行“ShortestPath IDE: Configure Competitive Programming Environment”以检测其实际路径。': 'The preset was saved, but one or more compilers are not installed yet. Finish the terminal installer, then run “ShortestPath IDE: Configure Competitive Programming Environment” again to detect their actual paths.'
	, 'ShortestPath IDE 已就绪。正在使用 {0}。': 'ShortestPath IDE is ready. Using {0}.'
	, '便携工具链由开箱配置页下载。请重新启动开箱配置以完成下载。': 'Portable toolchains are downloaded by the Initial Setup page. Restart Initial Setup to download them.'
	, '立即重新启动设置': 'Restart Setup Now'
	, '未能读取系统字体。请检查系统字体服务后重新打开此页面。': 'Could not read system fonts. Check the system font service, then reopen this page.'
	, '系统等宽字体': 'System Monospaced Fonts'
	, '内置及系统等宽字体': 'Bundled and System Monospaced Fonts'
	, '可选择内置 Fira Code 或检测到的系统等宽字体。': 'Choose the bundled Fira Code or a detected system monospaced font.'
	, '未发现系统等宽字体，可使用内置 Fira Code。': 'No system monospaced fonts were found. The bundled Fira Code is available.'
	, '系统字体': 'System Fonts'
	, '未发现可用的系统字体，无法选择代码字体。': 'No system fonts are available, so a code font cannot be selected.'
	, '未发现可用的系统等宽字体，无法选择代码字体。': 'No system monospaced fonts are available, so a code font cannot be selected.'
	, '检测系统等宽字体时出现错误。': 'An error occurred while detecting system monospaced fonts.'
	, '模板名称': 'Snippet Name'
	, '触发前缀': 'Prefix'
	, '触发：': 'Prefix: '
	, '模板内容': 'Snippet Body'
	, '说明（可选）': 'Description (optional)'
	, 'Include（逗号分隔，可选）': 'Include (comma-separated, optional)'
	, 'Exclude（逗号分隔，可选）': 'Exclude (comma-separated, optional)'
	, '新模板': 'New Snippet'
	, '尚未设置触发前缀': 'No prefix set'
	, '这个放松源已经添加过了。': 'This relax source has already been added.'
	, '请我喝杯咖啡': 'Buy Me a Coffee'
	, '报告问题': 'Report a Bug'
	, '无法打开问题反馈页面：{0}': 'Could not open the issue report page: {0}'
	, '如果 ShortestPath IDE 对你有帮助，欢迎支持项目持续维护与更新。': 'If ShortestPath IDE has been useful to you, please consider supporting its continued maintenance and updates.'
	, '打开支持页面': 'Open Support Page'
	, '关闭 7 天': 'Hide for 7 Days'
	, '7 天内不再显示': 'Hidden for 7 days'
	, '无法打开支持页面：{0}': 'Could not open the support page: {0}'
	, '使用文档': 'Documentation'
	, '在外部浏览器中查看 ShortestPath IDE 的功能说明与使用教程。': 'Read the ShortestPath IDE feature guide and tutorials in your external browser.'
	, '查看文档': 'View Documentation'
	, '配合 Competitive Champion 使用 IDE': 'Use the IDE with Competitive Champion'
	, '在外部浏览器中查看如何配合 Competitive Champion 使用 IDE。': 'Read how to use the IDE with Competitive Champion in your external browser.'
	, '无法打开文档页面：{0}': 'Could not open the documentation page: {0}'
	, '缩进': 'Indentation'
	, '缩进宽度与缩进字符；同时同步到当前工作目录的 .clang-format，避免自动格式化把代码改成 clang-format 默认的 2 空格。': 'Indentation width and character. This is also written to the .clang-format file in the current working folder so automatic formatting does not fall back to clang-format\'s default 2-space indentation.'
	, '空格': 'Spaces'
	, 'Error Lens 行内错误提示': 'Error Lens Inline Diagnostics'
	, '在出错那一行的行尾直接显示诊断文字；关闭后只保留编辑器自己的波浪线，写代码时依然实时报错。': 'Shows diagnostic text inline at the end of the offending line. When off, only the editor\'s own squiggles remain; diagnostics are still reported live while you type.'
	, 'Dark Reader 网页深色模式': 'Dark Reader Website Dark Mode'
	, '为内置浏览器中的网页启用深色模式，更改立即生效。': 'Enable dark mode for websites in the integrated browser. Changes take effect immediately.'
	, '跟随 IDE 主题': 'Follow IDE Theme'
	, '始终开启': 'Always On'
	, '自动检测网页深色主题': 'Auto Detect Website Dark Theme'
	, '网页已有深色主题时保留原样，避免重复转换。': 'Keep websites with their own dark theme unchanged to avoid applying dark mode twice.'
	, 'Dark Reader 排除站点': 'Dark Reader Excluded Sites'
	, '每行一个主机名，例如 www.example.com；不含协议或路径，子域名单独匹配。': 'One hostname per line, such as www.example.com, without a protocol or path. Subdomains are matched separately.'
};

export function localize(value: string): string {
	return vscode.env.language.toLowerCase().startsWith('zh') ? value : (english[value] ?? value);
}

export function localizeFormat(value: string, ...arguments_: readonly unknown[]): string {
	return localize(value).replace(/\{(\d+)\}/g, (match, index) => Object.hasOwn(arguments_, index) ? String(arguments_[Number(index)]) : match);
}

export function localizeToolchainProgress(message: string): string {
	if (vscode.env.language.toLowerCase().startsWith('en')) {
		return localize(message);
	}
	return message
		.replace(/^Preparing (.+)…$/, '正在准备 $1…')
		.replace(/^Downloading (.+)… (.+)$/, '正在下载 $1… $2')
		.replace(/^Extracting (.+)… (.+)$/, '正在解压 $1… $2')
		.replace(/^Installing bundled (.+)…$/, '正在安装内置 $1…')
		.replace(/^Connecting to download source for (.+)…$/, '正在连接 $1 的下载源…')
		.replace(/^Mirror unavailable for (.+); retrying with the official source…$/, '$1 镜像不可用，正在重试官方源…')
		.replace(/^(.+) is already installed; skipping extraction\.$/, '$1 已安装，跳过解压。')
		.replace(/^Portable toolchain installation complete\.$/, '便携工具链安装完成。')
		.replace(/^Toolchain download completed\.$/, '编译环境下载完成。')
		.replace(/^Download failed with HTTP (.+)\.$/, '下载失败，HTTP 状态码：$1。')
		.replace(/^Download connection timed out\.$/, '下载连接超时。')
		.replace(/^Download stalled while waiting for data\.$/, '下载等待数据时超时。')
		.replace(/^Download stalled while receiving data\.$/, '下载接收数据时超时。');
}

/**
 * The setup pages are inline Webviews. Keep their markup together, but run it
 * through one language boundary before it reaches the browser. Long sentences
 * intentionally remain keys: this prevents a partial replacement from changing
 * user content injected into a page.
 */
export function localizeWebviewHtml(html: string): string {
	if (vscode.env.language.toLowerCase().startsWith('zh')) {
		return html;
	}
	const strings = JSON.stringify(english).replace(/</g, '\\u003c');
	// Translate only rendered text and accessibility attributes in the browser.
	// In particular, never rewrite the HTML source: inline scripts contain the
	// serialized settings, mappings, and snippets that the page can save back.
	const script = `<script>(()=>{const strings=${strings};const ignoredText=new Set(['CODE','PRE','SCRIPT','STYLE','TEXTAREA','INPUT']);const translate=value=>{if(strings[value])return strings[value];return value.replace(/^(.+)（当前字体）$/,'$1 (current font)').replace(/^已检测到 (\\d+) 个系统等宽字体。$/,'Detected $1 system monospaced fonts.').replace(/^正在检测 (\\d+) 个系统字体中的等宽字体，请稍候。$/,'Detecting monospaced fonts among $1 system fonts. Please wait.').replace(/^可用 OJ 简称：(.*)$/,'Available OJ abbreviations: $1').replace(/^已安装（(.+)）。$/,'Installed ($1).').replace(/^(\\d+) 秒后删除$/,'Delete after $1 seconds').replace(/^编辑器默认 · (.+)$/,'Editor default · $1');};const replace=(node,value)=>{if(value!==node.nodeValue)node.nodeValue=value;};const visit=node=>{if(node.nodeType===Node.TEXT_NODE){const parent=node.parentElement;if(parent&&!ignoredText.has(parent.tagName)&&!parent.closest('[data-i18n-ignore]'))replace(node,translate(node.nodeValue||''));return;}if(!(node instanceof HTMLElement)||node.closest('[data-i18n-ignore]'))return;for(const attribute of ['aria-label','placeholder','title']){if(node.hasAttribute(attribute)){const value=translate(node.getAttribute(attribute)||'');if(value!==node.getAttribute(attribute))node.setAttribute(attribute,value);}}if(ignoredText.has(node.tagName))return;node.childNodes.forEach(visit);};document.documentElement.lang='en';visit(document.body);new MutationObserver(records=>records.forEach(record=>{if(record.type==='characterData')visit(record.target);else if(record.type==='attributes')visit(record.target);else record.addedNodes.forEach(visit)})).observe(document.body,{childList:true,characterData:true,attributes:true,subtree:true,attributeFilter:['aria-label','placeholder','title']});})();</script>`;
	return html.replace('</body>', `${script}</body>`);
}
