use std::sync::mpsc;
use std::time::Duration;

use block2::RcBlock;
use objc2::runtime::Bool;
use objc2_foundation::{NSError, NSString};
use objc2_local_authentication::{LAContext, LAPolicy};

/// macOS's own Touch ID sheet (falls back to the Mac password). `reason` is shown to the owner.
pub fn ask(reason: &str) -> bool {
    let (tx, rx) = mpsc::channel();
    let block = RcBlock::new(move |ok: Bool, _err: *mut NSError| { let _ = tx.send(ok.as_bool()); });
    unsafe {
        let ctx = LAContext::new();
        ctx.evaluatePolicy_localizedReason_reply(LAPolicy::DeviceOwnerAuthentication, &NSString::from_str(reason), &block);
    }
    rx.recv_timeout(Duration::from_secs(120)).unwrap_or(false)
}
