package storage

import (
	"errors"
	"fmt"
	"path/filepath"
	"syscall"
	"unsafe"
)

var shFileOperation = syscall.NewLazyDLL("shell32.dll").NewProc("SHFileOperationW")

// shFileOpStruct is SHFILEOPSTRUCTW (64-bit layout: natural alignment, as Go lays it out).
type shFileOpStruct struct {
	hwnd          uintptr
	wFunc         uint32
	pFrom         *uint16
	pTo           *uint16
	fFlags        uint16
	anyAborted    int32
	nameMappings  uintptr
	progressTitle *uint16
}

const (
	foDelete           = 0x3
	fofSilent          = 0x4
	fofNoConfirmation  = 0x10
	fofAllowUndo       = 0x40 // to the Recycle Bin, not deleted
	fofNoErrorUI       = 0x400
	fofWantNukeWarning = 0x4000 // too big for the Recycle Bin: Windows asks before deleting for good
)

// moveToTrash sends path to the Recycle Bin, as Explorer's Delete does.
func moveToTrash(_ string, path string) (string, error) {
	abs, err := filepath.Abs(path)
	if err != nil {
		return "", err
	}
	from, err := syscall.UTF16FromString(abs)
	if err != nil {
		return "", err
	}
	from = append(from, 0) // a list of paths, ended by an empty one
	op := shFileOpStruct{wFunc: foDelete, pFrom: &from[0], fFlags: fofAllowUndo | fofNoConfirmation | fofSilent | fofNoErrorUI | fofWantNukeWarning}
	r, _, _ := shFileOperation.Call(uintptr(unsafe.Pointer(&op)))
	switch {
	case r == 5 || r == 0x78: // ERROR_ACCESS_DENIED, DE_ACCESSDENIEDSRC (SHFileOperation's own code)
		return "", syscall.ERROR_ACCESS_DENIED
	case r != 0:
		return "", fmt.Errorf("Windows couldn't move it to the Recycle Bin (code %#x); use "+showIn, r)
	case op.anyAborted != 0:
		return "", errors.New("cancelled")
	}
	return "", nil
}
