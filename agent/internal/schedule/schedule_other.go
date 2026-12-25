//go:build !darwin && !linux && !windows

package schedule

import "errors"

func Install(string) error { return errors.New("no scheduler on this platform") }
func Remove() error        { return nil }
func Installed() bool      { return false }

// Stale is for the Mac's job; this one has not changed.
func Stale(string) bool { return false }
