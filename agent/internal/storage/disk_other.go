//go:build !darwin && !windows

package storage

// Disk is free (for this user) and total space of the disk holding path.
func Disk(path string) (free, total uint64, err error) { return statfsDisk(path) }
