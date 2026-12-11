//! Storage helpers the app keeps; the scan itself and moving to the Trash are in the tracker
//! (`devicetally storage`), shared with the terminal and the same on macOS, Linux and Windows.

/// Disk alert level for a used fraction: 0 none, 80, or 90 (percent).
pub fn alert_level(used: f64) -> u8 {
    if used >= 0.9 { 90 } else if used >= 0.8 { 80 } else { 0 }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn alert_levels() {
        assert_eq!((alert_level(0.5), alert_level(0.85), alert_level(0.95)), (0, 80, 90));
    }
}
