use std::{collections::BTreeMap,fs::File,io::BufReader};
fn main(){
 let entries:BTreeMap<_,_>=voltgeist_protocol::gamedb::parse_launchbox_metadata_xml(
  BufReader::new(File::open(std::env::args().nth(1).expect("Metadata.xml")).unwrap())).into_iter().collect();
 println!("{} titles, {} with art, {} with multiple, {} images",entries.len(),entries.values().filter(|x|x.bg.is_some()).count(),entries.values().filter(|x|!x.backgrounds.is_empty()).count(),entries.values().map(|x|usize::from(x.bg.is_some())+x.backgrounds.len()).sum::<usize>());
 let mut f=flate2::write::GzEncoder::new(File::create("crates/voltgeist-protocol/data/launchbox.json.gz").unwrap(),flate2::Compression::fast());
 serde_json::to_writer(&mut f,&serde_json::json!({"synced_at_epoch":0,"entries":entries})).unwrap();
 f.finish().unwrap();
}
