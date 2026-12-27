use std::{path::PathBuf, sync::mpsc, thread};

use tokio::sync::oneshot;

use crate::domain::{Error, Result};
use crate::storage::Store;

type Job = Box<dyn FnOnce(&mut Option<Store>, &std::path::Path) + Send>;

pub struct Workspace(mpsc::Sender<Job>);

impl Workspace {
    pub fn start(root: PathBuf) -> std::io::Result<Self> {
        let (sender, receiver) = mpsc::channel::<Job>();
        thread::Builder::new()
            .name("agility-storage".into())
            .spawn(move || {
                let mut store = None;
                for job in receiver {
                    job(&mut store, &root);
                }
            })?;
        Ok(Self(sender))
    }

    /// Open on the owner thread. A failed open leaves the next request free to retry.
    pub async fn run<T, F>(&self, operation: F) -> Result<T>
    where
        T: Send + 'static,
        F: FnOnce(&mut Store) -> Result<T> + Send + 'static,
    {
        let (tx, rx) = oneshot::channel();
        self.0
            .send(Box::new(move |slot, root| {
                let result = (|| {
                    if slot.as_ref().is_some_and(Store::file_returned) {
                        // Release the recovery-only lock before reopening a file put back by the user.
                        *slot = None;
                    }
                    if slot.is_none() {
                        *slot = Some(Store::open(root)?);
                    }
                    operation(slot.as_mut().ok_or(Error::Unavailable)?)
                })();
                let _ = tx.send(result);
            }))
            .map_err(|_| Error::Unavailable)?;
        rx.await.map_err(|_| Error::Unavailable)?
    }
}
