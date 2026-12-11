package storage

import (
	"errors"
	"os"
	"runtime"
	"syscall"
)

// showIn is the app's button for finding something in the file manager.
var showIn = map[bool]string{true: "Show in Finder", false: "Show in folder"}[runtime.GOOS == "darwin"]

// ErrNotAllowed: the path isn't one DeviceTally may move (see MayTrash).
var ErrNotAllowed = errors.New("this folder can't be moved to the Trash from DeviceTally; use " + showIn)

// Check says whether Trash would move path, without moving it (nil = it would).
func Check(home, path string) error {
	if !MayTrash(home, path, runtime.GOOS) {
		return ErrNotAllowed
	}
	if _, err := os.Lstat(path); err != nil {
		return errors.New("it's no longer there")
	}
	return nil
}

// Trash moves path to this system's Trash (Recycle Bin on Windows), where it can be restored until
// the Trash is emptied. Only what MayTrash allows. Returns where it went ("" if the system doesn't say).
func Trash(home, path string) (string, error) {
	if err := Check(home, path); err != nil {
		return "", err
	}
	to, err := moveToTrash(home, path)
	return to, plain(err)
}

// plain says why a move failed, in words a person can act on.
func plain(err error) error {
	switch {
	case err == nil:
		return nil
	case errors.Is(err, os.ErrPermission):
		// An administrator's folder, or one macOS guards: Finder (Explorer) can ask for what's needed.
		return errors.New("not allowed to move it from here: use " + showIn + " and delete it there")
	case errors.Is(err, syscall.EXDEV):
		return errors.New("it's on another drive than the Trash: use " + showIn + " and delete it there")
	}
	return err
}
