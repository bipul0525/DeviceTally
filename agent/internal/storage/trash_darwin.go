package storage

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"
)

// moveToTrash renames path into ~/.Trash, as Finder does (without Finder's Put Back record; the app
// uses macOS's own call for that). A process without Full Disk Access may add to the Trash but not
// list it, so a free name is found by looking at each candidate: the plain name, then with the time
// added, like Finder ("name 14.03.27").
func moveToTrash(home, path string) (string, error) {
	trash := filepath.Join(home, ".Trash")
	if err := os.MkdirAll(trash, 0o700); err != nil {
		return "", err
	}
	name := filepath.Base(path)
	stamp := time.Now().Format("15.04.05")
	for n := 0; n < 100; n++ {
		to := filepath.Join(trash, name)
		if n > 0 {
			to = filepath.Join(trash, fmt.Sprintf("%s %s", name, stamp))
		}
		if n > 1 {
			to = fmt.Sprintf("%s %d", to, n)
		}
		if _, err := os.Lstat(to); errors.Is(err, os.ErrNotExist) {
			return to, os.Rename(path, to)
		}
	}
	return "", errors.New("couldn't find a free name in the Trash")
}
