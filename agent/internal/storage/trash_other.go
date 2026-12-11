//go:build !darwin && !windows

package storage

import (
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// moveToTrash follows the freedesktop.org Trash spec (GNOME, KDE, XFCE…): the item goes to
// Trash/files, and Trash/info records where it came from, so the file manager can restore it.
func moveToTrash(home, path string) (string, error) {
	data := os.Getenv("XDG_DATA_HOME")
	if data == "" {
		data = filepath.Join(home, ".local", "share")
	}
	trash := filepath.Join(data, "Trash")
	files, info := filepath.Join(trash, "files"), filepath.Join(trash, "info")
	if err := os.MkdirAll(files, 0o700); err != nil {
		return "", err
	}
	if err := os.MkdirAll(info, 0o700); err != nil {
		return "", err
	}
	abs, _ := filepath.Abs(path)
	parts := strings.Split(abs, "/")
	for i := range parts {
		parts[i] = url.PathEscape(parts[i])
	}
	record := fmt.Sprintf("[Trash Info]\nPath=%s\nDeletionDate=%s\n", strings.Join(parts, "/"), time.Now().Format("2006-01-02T15:04:05"))
	base := filepath.Base(path)
	for n := 1; n < 1000; n++ {
		name := base
		if n > 1 {
			name = fmt.Sprintf("%s.%d", base, n)
		}
		// The info file is created first, exclusively: it reserves the name.
		f, err := os.OpenFile(filepath.Join(info, name+".trashinfo"), os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
		if os.IsExist(err) {
			continue
		}
		if err != nil {
			return "", err
		}
		f.WriteString(record)
		f.Close()
		to := filepath.Join(files, name)
		if err := os.Rename(path, to); err != nil {
			os.Remove(filepath.Join(info, name+".trashinfo"))
			return "", err
		}
		return to, nil
	}
	return "", fmt.Errorf("the Trash has too many items named %s", base)
}
