//! Explicit, single-device V1 GATT profile transaction. No background scanning.
use btleplug::{
    api::{
        Central, CharPropFlags, Characteristic, Manager as _, Peripheral as _, ScanFilter,
        ValueNotification, WriteType,
    },
    platform::{Manager, Peripheral},
};
use futures::{stream::BoxStream, StreamExt};
use tokio::time::{sleep, timeout, Duration};
use voltgeist_protocol::{
    eightbitdo::{
        validate_safe_eightbitdo_packet, EightBitDoProfilePatch, EightBitDoProfileSummary, Format,
        Profile,
    },
    ControllerModelId as Model,
};
struct Channel {
    device: Peripheral,
    characteristic: Characteristic,
    notifications: BoxStream<'static, ValueNotification>,
    pid: u16,
}
impl Channel {
    async fn exchange(&mut self, request: [u8; 64]) -> Result<Vec<u8>, String> {
        validate_safe_eightbitdo_packet(&request)?;
        let cmd = request[3];
        if !matches!(cmd, 1 | 2 | 6) || request[1] > 62 {
            return Err("Invalid GATT command".into());
        }
        self.device
            .write(
                &self.characteristic,
                &request[2..2 + request[1] as usize],
                WriteType::WithResponse,
            )
            .await
            .map_err(|e| e.to_string())?;
        timeout(Duration::from_secs(if cmd == 6 { 5 } else { 2 }), async {
            while let Some(event) = self.notifications.next().await {
                let d = event.value;
                if event.uuid != self.characteristic.uuid || !d.starts_with(&[4, 0, cmd, 0]) {
                    continue;
                }
                if cmd == 2 && (d.len() < 16 + request[7] as usize || d[12..16] != request[15..19])
                {
                    continue;
                }
                let mut reply = vec![0; 64];
                reply[..6].copy_from_slice(&[2, 4, 4, 0, cmd, 0]);
                let n = (d.len() - 4).min(58);
                reply[6..6 + n].copy_from_slice(&d[4..4 + n]);
                return Ok(reply);
            }
            Err("Bluetooth disconnected".to_string())
        })
        .await
        .map_err(|_| "Bluetooth response timed out")?
    }
    async fn read(&mut self) -> Result<Profile, String> {
        let mut replies = Vec::new();
        for req in Format::Bluetooth.read_requests_for_pid(self.pid) {
            replies.push(self.exchange(req).await?);
        }
        Format::Bluetooth
            .decode_replies(&replies)
            .map_err(str::to_string)
    }
    async fn configure(
        &mut self,
        patch: Option<EightBitDoProfilePatch>,
    ) -> Result<EightBitDoProfileSummary, String> {
        let mut record = self.read().await?;
        if let Some(patch) = patch {
            record.apply_patch(&patch)?;
            for req in Format::Bluetooth.write_requests_for_pid(self.pid, &record.full_chunks())? {
                self.exchange(req).await?;
            }
            sleep(Duration::from_millis(100)).await;
            self.exchange(Format::Bluetooth.commit_request()).await?;
            let actual = self.read().await?;
            if let Some(i) = record.matches_readback(&actual) {
                return Err(format!("Bluetooth readback differs at byte {i}"));
            }
            return Ok(actual.summary());
        }
        Ok(record.summary())
    }
}
pub async fn configure(
    model: Model,
    patch: Option<EightBitDoProfilePatch>,
) -> Result<EightBitDoProfileSummary, String> {
    static BUS: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _guard = BUS
        .try_lock()
        .map_err(|_| "Bluetooth operation in progress")?;
    let (prefix, pid) = match model {
        Model::EightbitdoUltimateBt => ("80NA", 0x6007),
        Model::EightbitdoPro2 => ("8ap", 0x6003),
        _ => return Err("Select Ultimate Bluetooth or Pro 2".into()),
    };
    let manager = Manager::new().await.map_err(|e| e.to_string())?;
    let adapter = manager
        .adapters()
        .await
        .map_err(|e| e.to_string())?
        .into_iter()
        .next()
        .ok_or("No Bluetooth adapter")?;
    adapter
        .start_scan(ScanFilter::default())
        .await
        .map_err(|e| e.to_string())?;
    sleep(Duration::from_secs(3)).await;
    let _ = adapter.stop_scan().await;
    let mut matches = Vec::new();
    for device in adapter.peripherals().await.map_err(|e| e.to_string())? {
        if device
            .properties()
            .await
            .ok()
            .flatten()
            .and_then(|p| p.local_name)
            .is_some_and(|s| s.starts_with(prefix))
        {
            matches.push(device);
        }
    }
    if matches.len() != 1 {
        return Err("Power on exactly one matching Bluetooth controller.".into());
    }
    let device = matches.remove(0);
    let owned = !device.is_connected().await.map_err(|e| e.to_string())?;
    if owned {
        timeout(Duration::from_secs(8), device.connect())
            .await
            .map_err(|_| "Bluetooth connection timed out")?
            .map_err(|e| e.to_string())?;
    }
    let result = async {
        device
            .discover_services()
            .await
            .map_err(|e| e.to_string())?;
        let characteristic = device
            .characteristics()
            .into_iter()
            .filter(|c| {
                c.service_uuid.as_u128() == 0x0000ff10_0000_1000_8000_00805f9b34fb
                    && matches!(
                        c.uuid.as_u128(),
                        0x0000ff11_0000_1000_8000_00805f9b34fb
                            | 0x0000ff13_0000_1000_8000_00805f9b34fb
                    )
                    && c.properties
                        .contains(CharPropFlags::NOTIFY | CharPropFlags::WRITE)
            })
            .max_by_key(|c| c.uuid)
            .ok_or("Missing V1 Bluetooth profile service")?;
        let notifications = device.notifications().await.map_err(|e| e.to_string())?;
        device
            .subscribe(&characteristic)
            .await
            .map_err(|e| e.to_string())?;
        let mut channel = Channel {
            device: device.clone(),
            characteristic,
            notifications,
            pid,
        };
        let result = channel.configure(patch).await;
        let _ = device.unsubscribe(&channel.characteristic).await;
        result
    }
    .await;
    if owned {
        let _ = device.disconnect().await;
    }
    result
}
