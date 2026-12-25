// Programs, scripts, installers and shortcuts. FLUX offers "Open" for every other finished file
// and shows these in their folder instead, so nothing in FLUX runs a file that came from the
// internet. The desktop shell refuses the same list, and executable files whatever their name
// (PROGRAM_TYPES in desktop/src-tauri/src/main.rs; test/openable.test.ts keeps the lists equal).
export const programTypes = [
  'action', 'afploc', 'app', 'appimage', 'applescript', 'application', 'appref-ms', 'appx',
  'appxbundle', 'bash', 'bat', 'cmd', 'com', 'command', 'cpl', 'csh', 'deb', 'desktop', 'dmg',
  'exe', 'fileloc', 'fish', 'flatpakref', 'ftploc', 'gadget', 'hta', 'inetloc', 'inf', 'jar',
  'jnlp', 'js', 'jse', 'kext', 'ksh', 'lnk', 'mobileconfig', 'mpkg', 'msc', 'msi', 'msix',
  'msixbundle', 'osax', 'pif', 'pkg', 'pl', 'plugin', 'prefpane', 'ps1', 'psm1', 'py', 'pyw', 'rb',
  'reg', 'rpm', 'run', 'saver', 'scpt', 'scptd', 'scr', 'sh', 'shortcut', 'snap', 'tcsh',
  'terminal', 'tool', 'url', 'vbe', 'vbs', 'vncloc', 'webloc', 'workflow', 'wsf', 'wsh', 'zsh',
];

/** Whether the file's name marks it as a program (a leading dot alone is not an extension). */
export function isProgram(path: string) {
  const name = path.split(/[\\/]/).pop() ?? '';
  const dot = name.lastIndexOf('.');
  return dot > 0 && programTypes.includes(name.slice(dot + 1).toLowerCase());
}

/** A finished file FLUX can open with its default app. */
export function canOpen(job: { status: string; outputPath?: string }) {
  return job.status === 'completed' && !!job.outputPath && !isProgram(job.outputPath);
}
