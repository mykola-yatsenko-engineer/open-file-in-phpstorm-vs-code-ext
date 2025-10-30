import * as vscode from "vscode";
import { exec } from "child_process";
import * as path from "path";

export function activate(context: vscode.ExtensionContext) {
  const disposable = vscode.commands.registerCommand(
    "openInPhpStorm.openFile",
    async () => {
      const editor = vscode.window.activeTextEditor;

      if (!editor) {
        vscode.window.showWarningMessage("No active editor found.");
        return;
      }

      const filePath = editor.document.fileName;
      const absolutePath = path.resolve(filePath);

      // Get the current line number (VS Code uses 0-based, PHPStorm uses 1-based)
      const currentLine = editor.selection.active.line + 1;

      // Try different methods to open PHPStorm at the specific line
      await openInPhpStorm(absolutePath, currentLine);
    }
  );

  context.subscriptions.push(disposable);
}

async function openInPhpStorm(
  filePath: string,
  lineNumber?: number
): Promise<void> {
  const isMac = process.platform === "darwin";

  if (isMac) {
    // Try methods sequentially until one works
    const methods: (() => Promise<void>)[] = [];

    if (lineNumber) {
      // Method 1: Find PHPStorm using mdfind and use executable directly (most reliable)
      methods.push(() => findAndOpenPhpStorm(filePath, lineNumber));

      // Method 2: Try PHPStorm executable directly with --line
      const phpStormPaths = [
        "/Applications/PhpStorm.app/Contents/MacOS/phpstorm",
        "/Applications/PhpStorm.app/Contents/MacOS/phpstorm.sh",
      ];
      for (const phpStormPath of phpStormPaths) {
        methods.push(() =>
          executeCommand(`"${phpStormPath}" --line ${lineNumber} "${filePath}"`)
        );
      }

      // Method 3: Try charm with --line flag
      methods.push(() =>
        executeCommand(`charm --line ${lineNumber} "${filePath}"`)
      );

      // Method 4: Try charm with file:line format
      methods.push(() => executeCommand(`charm "${filePath}:${lineNumber}"`));

      // Method 5: Try using osascript to open with line number
      methods.push(() => openWithOsascript(filePath, lineNumber));

      // Method 6: Fallback without line number
      methods.push(() => executeCommand(`open -a "PhpStorm" "${filePath}"`));
    } else {
      methods.push(() => executeCommand(`charm "${filePath}"`));
      methods.push(() => executeCommand(`open -a "PhpStorm" "${filePath}"`));
    }

    // Try each method until one succeeds
    for (const method of methods) {
      try {
        await method();
        const lineInfo = lineNumber ? ` at line ${lineNumber}` : "";
        vscode.window.showInformationMessage(
          `Opening file in PHPStorm: ${path.basename(filePath)}${lineInfo}`
        );
        return;
      } catch (error) {
        // Continue to next method
        continue;
      }
    }

    // If all methods failed
    vscode.window.showErrorMessage(
      `Failed to open file in PHPStorm.\n\n` +
        `Make sure PHPStorm is installed and the command-line launcher is configured.\n` +
        `On macOS: Tools → Create Command-Line Launcher`
    );
  } else {
    // Linux/Windows
    const commands = lineNumber
      ? [
          `phpstorm --line ${lineNumber} "${filePath}"`,
          `pstorm --line ${lineNumber} "${filePath}"`,
          `charm --line ${lineNumber} "${filePath}"`,
          `phpstorm "${filePath}:${lineNumber}"`,
          `pstorm "${filePath}:${lineNumber}"`,
          `charm "${filePath}:${lineNumber}"`,
        ]
      : [
          `phpstorm "${filePath}"`,
          `pstorm "${filePath}"`,
          `charm "${filePath}"`,
        ];

    for (const command of commands) {
      try {
        await executeCommand(command);
        const lineInfo = lineNumber ? ` at line ${lineNumber}` : "";
        vscode.window.showInformationMessage(
          `Opening file in PHPStorm: ${path.basename(filePath)}${lineInfo}`
        );
        return;
      } catch (error) {
        continue;
      }
    }

    vscode.window.showErrorMessage(
      `Failed to open file in PHPStorm.\n\n` +
        `Make sure PHPStorm is installed and the command-line launcher is configured.\n` +
        `On Linux: Tools → Create Command-Line Launcher`
    );
  }
}

function executeCommand(command: string): Promise<void> {
  return new Promise((resolve, reject) => {
    exec(command, { timeout: 5000 }, (error, stdout, stderr) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}

function findAndOpenPhpStorm(
  filePath: string,
  lineNumber: number
): Promise<void> {
  return new Promise((resolve, reject) => {
    // Find PHPStorm using mdfind
    exec(
      `mdfind "kMDItemCFBundleIdentifier == 'com.jetbrains.PhpStorm'" | head -1`,
      (error, phpStormPath, stderr) => {
        if (error || !phpStormPath || !phpStormPath.trim()) {
          reject(new Error("PHPStorm not found"));
          return;
        }

        const execPath = `${phpStormPath.trim()}/Contents/MacOS/phpstorm`;

        // Try with --line flag
        exec(`"${execPath}" --line ${lineNumber} "${filePath}"`, (error2) => {
          if (error2) {
            // Try without --line but with file:line format
            exec(`"${execPath}" "${filePath}:${lineNumber}"`, (error3) => {
              if (error3) {
                reject(error3);
              } else {
                resolve();
              }
            });
          } else {
            resolve();
          }
        });
      }
    );
  });
}

function openWithOsascript(
  filePath: string,
  lineNumber: number
): Promise<void> {
  return new Promise((resolve, reject) => {
    // Use osascript to find and open PHPStorm with line number
    // PHPStorm supports opening files with line numbers using the executable directly
    const script = `
      tell application "Finder"
        set phpstormApp to application file id "com.jetbrains.PhpStorm"
        set appPath to POSIX path of (application file id "com.jetbrains.PhpStorm" as alias)
        set execPath to appPath & "Contents/MacOS/phpstorm"
        do shell script "'" & execPath & "' --line ${lineNumber} '" & "${filePath.replace(
      /'/g,
      "'\\''"
    )}" & "'"
      end tell
    `
      .replace(/\n\s+/g, " ")
      .trim();

    exec(`osascript -e '${script}'`, (error, stdout, stderr) => {
      if (error) {
        // Try alternative: find PHPStorm using mdfind
        exec(
          `phpstormPath=$(mdfind "kMDItemCFBundleIdentifier == 'com.jetbrains.PhpStorm'" | head -1); "$phpstormPath/Contents/MacOS/phpstorm" --line ${lineNumber} "${filePath}"`,
          (error2) => {
            if (error2) {
              reject(error2);
            } else {
              resolve();
            }
          }
        );
      } else {
        resolve();
      }
    });
  });
}

export function deactivate() {}
