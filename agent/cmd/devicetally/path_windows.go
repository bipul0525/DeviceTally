package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

// onPath adds the tracker's folder to this user's PATH, so `devicetally` works in a new terminal
// (PowerShell, Command Prompt, Windows Terminal). Read from the registry first (cheap; this runs at
// each sync); PowerShell writes it only when missing.
func onPath(exe string) string {
	dir := filepath.Dir(exe)
	if inUserPath(dir) {
		return dir
	}
	setUserPath(`$new = ((($p -split ';') + $d) | Where-Object { $_ }) -join ';'`, dir)
	return dir
}

func offPath(exe string) {
	setUserPath(`$new = (($p -split ';') | Where-Object { $_ -and $_ -ne $d }) -join ';'`, filepath.Dir(exe))
}

// setUserPath runs change (which sets $new from $p and $d) on the user's PATH exactly as stored:
// entries like %USERPROFILE%\go\bin stay unexpanded and the value stays REG_EXPAND_SZ
// ([Environment]::SetEnvironmentVariable would flatten both). Setting and clearing a throwaway
// variable then tells running programs (Explorer, new terminals) that the environment changed.
func setUserPath(change, dir string) {
	script := `$k = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true); ` +
		`$p = [string]$k.GetValue('Path', '', 'DoNotExpandEnvironmentNames'); ` + change + `; ` +
		`if ($new -ne $p) { $k.SetValue('Path', $new, 'ExpandString'); ` +
		`[Environment]::SetEnvironmentVariable('DEVICETALLY_PATH_CHANGED', '1', 'User'); [Environment]::SetEnvironmentVariable('DEVICETALLY_PATH_CHANGED', $null, 'User') }; $k.Close()`
	cmd := exec.Command("powershell", "-NoProfile", "-NonInteractive", "-Command", "$d = '"+strings.ReplaceAll(dir, "'", "''")+"'; "+script)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000} // CREATE_NO_WINDOW
	cmd.Run()
}

// inUserPath reads HKCU\Environment\Path.
func inUserPath(dir string) bool {
	var k syscall.Handle
	if syscall.RegOpenKeyEx(syscall.HKEY_CURRENT_USER, syscall.StringToUTF16Ptr("Environment"), 0, syscall.KEY_READ, &k) != nil {
		return false
	}
	defer syscall.RegCloseKey(k)
	name := syscall.StringToUTF16Ptr("Path")
	var typ, n uint32
	if syscall.RegQueryValueEx(k, name, nil, &typ, nil, &n) != nil || n == 0 {
		return false
	}
	buf := make([]uint16, n/2+1)
	if syscall.RegQueryValueEx(k, name, nil, &typ, (*byte)(unsafe.Pointer(&buf[0])), &n) != nil {
		return false
	}
	for _, p := range strings.Split(syscall.UTF16ToString(buf), ";") {
		if strings.EqualFold(filepath.Clean(strings.TrimSpace(p)), filepath.Clean(dir)) {
			return true
		}
	}
	return false
}

// alive reports whether a process still runs.
func alive(pid int) bool {
	p, err := os.FindProcess(pid) // opens it: an error once it is gone
	if err != nil {
		return false
	}
	p.Release()
	return true
}
