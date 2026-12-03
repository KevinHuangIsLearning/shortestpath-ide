/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

'use strict';

exports.createCommand = ({ stage, locale }) => stage === 'homebrew'
	? `export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v brew >/dev/null 2>&1; then
	${String(locale || '').toLowerCase().startsWith('zh')
		? `installer='/bin/zsh -c "$(curl -fsSL https://gitee.com/cunkai/HomebrewCN/raw/master/Homebrew.sh)"'`
		: `installer='/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"'`}
	osascript -e 'on run argv' -e 'tell application "Terminal"' -e 'activate' -e 'do script item 1 of argv' -e 'end tell' -e 'end run' "$installer"
	echo "Homebrew installer opened in Terminal. Complete it there, including any administrator password prompt."
	until command -v brew >/dev/null 2>&1; do sleep 5; done
fi`
	: stage === 'xcode'
		? 'if ! xcode-select -p >/dev/null 2>&1; then xcode-select --install || true; echo "Waiting for Xcode Command Line Tools installation…"; until xcode-select -p >/dev/null 2>&1; do sleep 5; done; fi'
	: 'export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"; brew install gcc llvm';

exports.createProcess = input => ({
	executable: 'zsh',
	args: ['-lc', exports.createCommand(input)],
	displayName: input.stage === 'xcode' ? 'Xcode Command Line Tools' : input.stage === 'homebrew' ? 'Homebrew' : 'GCC and LLVM toolchain'
});
