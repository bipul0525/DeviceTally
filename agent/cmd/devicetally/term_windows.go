package main

import "syscall"

var setConsoleMode = syscall.NewLazyDLL("kernel32.dll").NewProc("SetConsoleMode")

// enableColor turns on escape codes in the Windows console (Windows 10 and later); false where the
// console can't show them.
func enableColor() bool {
	h, err := syscall.GetStdHandle(syscall.STD_OUTPUT_HANDLE)
	if err != nil {
		return false
	}
	var mode uint32
	if syscall.GetConsoleMode(h, &mode) != nil {
		return false
	}
	const virtualTerminal = 0x4 // ENABLE_VIRTUAL_TERMINAL_PROCESSING
	r, _, _ := setConsoleMode.Call(uintptr(h), uintptr(mode|virtualTerminal))
	return r != 0
}
