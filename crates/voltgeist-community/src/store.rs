use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use crate::client::{
    build_ecdsa_worker_request, build_worker_request, execute_worker_request, WorkerHttpResponse,
    VoltgeistWorkerConfig, DEFAULT_WORKER_URL,
};
use crate::crypto::{
    generate_p256_keypair, load_vault_keypair, now_unix_ms, sign_worker_payload,
    solve_pow_challenge,
};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub enum CommunityItemKind {
    FullSetups,
    Profiles,
    Curves,
    ScreenMedia,
    RgbLighting,
    Vibration,
    Macros,
    CuratedPacks,
}

impl CommunityItemKind {
    pub fn label(self) -> &'static str {
        match self {
            Self::FullSetups => "Full Setups",
            Self::Profiles => "Profiles",
            Self::Curves => "Analog Curves",
            Self::ScreenMedia => "Screen Art",
            Self::RgbLighting => "RGB Lighting",
            Self::Vibration => "Vibration",
            Self::Macros => "Macros",
            Self::CuratedPacks => "Curated Packs",
        }
    }

    pub fn from_label(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "profiles" | "profile" => Some(Self::Profiles),
            "curves" | "curve" | "analog curves" | "analog curve" => Some(Self::Curves),
            "macros" | "macro" => Some(Self::Macros),
            "screen media" | "screen_media" | "screenmedia" | "screen" | "screen art" => {
                Some(Self::ScreenMedia)
            }
            "rgb" | "rgb lighting" | "lighting" => Some(Self::RgbLighting),
            "vibration" | "haptics" => Some(Self::Vibration),
            "full setups" | "full_setups" | "fullsetups" | "full setup" | "setup" | "setups" => {
                Some(Self::FullSetups)
            }
            "curated packs" | "curated pack" | "packs" | "pack" => Some(Self::CuratedPacks),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CommunityItem {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub description: String,
    pub author: String,
    pub author_role: String,
    pub author_badge_id: String,
    pub author_avatar_badge: String,
    pub target_model: String,
    pub target_mode: String,
    pub game_tag: String,
    pub featured: bool,
    pub verified_count: u32,
    pub votes: u32,
    pub installs: u32,
    pub payload_json: String,
    pub created_at: String,
    pub voted_by_me: bool,
    pub installed_by_me: bool,
    #[serde(default)]
    pub asset_url: Option<String>,
    #[serde(default)]
    pub media_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PublicChatMessage {
    pub id: String,
    pub channel_id: String,
    #[serde(default)]
    pub author_uid: Option<String>,
    pub author: String,
    pub role_label: String,
    pub role_color: String,
    pub badge_id: String,
    pub avatar_verified: bool,
    pub body: String,
    pub sent_at: String,
    pub pinned: bool,
    pub reply_to_author: Option<String>,
    pub reply_to_snippet: Option<String>,
    pub reactions: BTreeMap<String, u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CommunityItemComment {
    pub id: String,
    pub item_id: String,
    #[serde(default)]
    pub author_uid: Option<String>,
    pub author: String,
    pub role_label: String,
    pub role_color: String,
    pub badge_id: String,
    pub body: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct BadgeCatalogEntry {
    pub id: String,
    pub name: String,
    pub description: String,
    pub rarity: String,
    pub icon_key: String,
    pub bg_hex: String,
    pub border_hex: String,
    pub text_hex: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CommunityMember {
    pub uid: String,
    pub handle: String,
    pub role_label: String,
    pub role_color: String,
    pub badge_id: String,
    #[serde(default)]
    pub equipped_badge_raw: Option<String>,
    #[serde(default)]
    pub badges: Vec<String>,
    pub online: bool,
    pub karma: u32,
    pub uploads: u32,
    #[serde(default)]
    pub installs_received: u32,
    #[serde(default)]
    pub pfp_url: Option<String>,
    #[serde(default)]
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CommunityRequestItem {
    pub id: String,
    pub title: String,
    pub game_tag: String,
    pub target_model: String,
    pub author: String,
    pub bounty_votes: u32,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct IdentityVaultProfile {
    pub uid: String,
    pub handle: String,
    pub role_label: String,
    #[serde(default)]
    pub role_color: String,
    pub badges: Vec<String>,
    #[serde(default)]
    pub equipped_badge: Option<String>,
    #[serde(default)]
    pub pfp_url: Option<String>,
    #[serde(default)]
    pub karma: u32,
    #[serde(default)]
    pub uploads: u32,
    #[serde(default)]
    pub installs_received: u32,
    pub recovery_key: String,
    pub vault_layers: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommunityFeedResponse {
    pub items: Vec<CommunityItem>,
    pub worker_url: String,
    pub sync_mode: String,
    pub total_items: usize,
    pub dm_policy: String,
    pub online_count: usize,
    pub members: Vec<CommunityMember>,
    pub requests: Vec<CommunityRequestItem>,
    pub identity: Option<IdentityVaultProfile>,
    #[serde(default)]
    pub badge_catalog: Vec<BadgeCatalogEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommunityActionResult {
    pub ok: bool,
    pub message: String,
    pub item: Option<CommunityItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct PersistedCommunityState {
    #[serde(default)]
    items: Vec<CommunityItem>,
    #[serde(default)]
    chat: Vec<PublicChatMessage>,
    #[serde(default)]
    voted_pairs: Vec<(String, String)>,
    #[serde(default)]
    installed_pairs: Vec<(String, String)>,
    #[serde(default)]
    identity: Option<IdentityVaultProfile>,
    #[serde(default)]
    requests: Vec<CommunityRequestItem>,
    #[serde(default)]
    members: Vec<CommunityMember>,
    #[serde(default)]
    badge_catalog: Vec<BadgeCatalogEntry>,
}

/// Shared local Voltgeist storage directory (supports portable `./data` folder next to executable).
pub fn community_data_dir() -> PathBuf {
    crate::migration::migrate_legacy_data_once();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            let portable = parent.join("data");
            if portable.is_dir() {
                return portable;
            }
        }
    }
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        PathBuf::from(local).join("Voltgeist")
    } else if let Ok(home) = std::env::var("HOME") {
        PathBuf::from(home).join(".local").join("share").join("Voltgeist")
    } else {
        std::env::temp_dir().join("voltgeist")
    }
}

fn now_unix_string() -> String {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs().to_string())
        .unwrap_or_else(|_| "0".into())
}

/// Reads the user's real existing Voltgeist V0.027 / V0.028 ECDSA identity vault from disk if present.
fn load_existing_voltgeist_identity() -> Option<IdentityVaultProfile> {
    if cfg!(test) { return None; }
    let mat = load_vault_keypair()?;
    Some(IdentityVaultProfile {
        uid: mat.uid,
        handle: mat.handle,
        role_label: "Registered Maker".into(),
        role_color: "#93C5FD".into(),
        badges: Vec::new(),
        equipped_badge: None,
        pfp_url: None,
        karma: 0,
        uploads: 0,
        installs_received: 0,
        recovery_key: if mat.private_key_pkcs8_b64.is_empty() {
            "Loaded from local Voltgeist Vault".into()
        } else {
            "ECDSA P-256 Key Active in Local Vault".into()
        },
        vault_layers: mat.vault_paths,
    })
}

fn map_worker_badge_key(badge_id: &str) -> String {
    let trimmed = badge_id.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    match trimmed {
        "amjad-verified" => "badge-owner".into(),
        "pixel-smith" => "badge-screen-smith".into(),
        "upvoted-10" => "badge-rising-spark".into(),
        "upvoted-100" => "badge-community-pillar".into(),
        "upvoted-500" => "badge-karma-legend".into(),
        "verified-tester" => "badge-community-hero".into(),
        other if other.starts_with("badge-") => other.to_string(),
        other => format!("badge-{other}"),
    }
}

fn resolve_asset_url(base_url: &str, raw: Option<&str>) -> Option<String> {
    let url = raw?.trim();
    if url.is_empty() {
        return None;
    }
    if url.starts_with("http://") || url.starts_with("https://") {
        Some(url.to_string())
    } else {
        let base = base_url.trim_end_matches('/');
        if url.starts_with('/') {
            Some(format!("{base}{url}"))
        } else {
            Some(format!("{base}/{url}"))
        }
    }
}

fn parse_worker_catalog_json(base_url: &str, body: &str) -> Option<(Vec<CommunityItem>, usize)> {
    let v: serde_json::Value = serde_json::from_str(body).ok()?;
    let online_count = v.get("onlineCount").and_then(|x| x.as_u64()).unwrap_or(0) as usize;
    let arr = v.get("items")?.as_array()?;
    let mut items = Vec::with_capacity(arr.len());
    for entry in arr {
        let id = entry.get("id").and_then(|x| x.as_str()).unwrap_or("").to_string();
        if id.is_empty() {
            continue;
        }
        let raw_cat = entry.get("category").and_then(|x| x.as_str()).unwrap_or("setup");
        let kind = CommunityItemKind::from_label(raw_cat)
            .map(|k| k.label().to_string())
            .unwrap_or_else(|| raw_cat.to_string());
        let media_type = entry
            .get("mediaType")
            .and_then(|x| x.as_str())
            .unwrap_or("none")
            .to_string();
        let creator = entry.get("creator");
        let author = creator
            .and_then(|c| c.get("handle"))
            .and_then(|x| x.as_str())
            .unwrap_or("Maker")
            .to_string();
        let author_role = creator
            .and_then(|c| c.get("roleTitle"))
            .and_then(|x| x.as_str())
            .unwrap_or("Member")
            .to_string();
        let raw_badge = creator
            .and_then(|c| c.get("equippedBadge"))
            .and_then(|x| x.as_str())
            .unwrap_or("");
        let author_badge_id = map_worker_badge_key(raw_badge);
        let game_tag = entry
            .get("gameTags")
            .and_then(|x| x.as_array())
            .and_then(|a| a.first())
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string();
        let share_code = entry
            .get("shareCode")
            .and_then(|x| x.as_str())
            .map(|s| s.trim())
            .filter(|s| !s.is_empty());
        let payload_json = match (entry.get("payload").filter(|p| !p.is_null()), share_code) {
            (Some(p), Some(code)) => {
                let mut cloned = p.clone();
                if let Some(obj) = cloned.as_object_mut() {
                    obj.insert("shareCode".into(), serde_json::Value::String(code.to_string()));
                }
                cloned.to_string()
            }
            (Some(p), None) => p.to_string(),
            (None, Some(code)) => serde_json::json!({ "shareCode": code }).to_string(),
            (None, None) => "{}".into(),
        };
        let asset_url = resolve_asset_url(
            base_url,
            entry.get("assetUrl").and_then(|x| x.as_str()),
        );
        let raw_score = entry
            .get("score")
            .and_then(|x| x.as_i64())
            .unwrap_or_else(|| entry.get("upvotes").and_then(|x| x.as_i64()).unwrap_or(0));

        items.push(CommunityItem {
            id,
            kind,
            title: entry.get("title").and_then(|x| x.as_str()).unwrap_or("").to_string(),
            description: entry.get("description").and_then(|x| x.as_str()).unwrap_or("").to_string(),
            author,
            author_role,
            author_badge_id,
            author_avatar_badge: if media_type != "none" {
                media_type.to_uppercase()
            } else {
                raw_cat.to_uppercase()
            },
            target_model: entry
                .get("modelId")
                .and_then(|x| x.as_str())
                .unwrap_or("x20-pro")
                .replace('-', "_"),
            target_mode: entry
                .get("connectionMode")
                .and_then(|x| x.as_str())
                .unwrap_or("native")
                .replace('-', "_"),
            game_tag,
            featured: entry.get("featuredRank").and_then(|x| x.as_i64()).unwrap_or(0) > 0,
            verified_count: entry.get("worksCount").and_then(|x| x.as_u64()).unwrap_or(0) as u32,
            votes: raw_score.max(0) as u32,
            installs: entry.get("installs").and_then(|x| x.as_u64()).unwrap_or(0) as u32,
            payload_json,
            created_at: entry.get("createdAt").and_then(|x| x.as_str()).unwrap_or("").to_string(),
            voted_by_me: false,
            installed_by_me: false,
            asset_url,
            media_type,
        });
    }
    Some((items, online_count))
}

fn parse_worker_members_json(base_url: &str, body: &str) -> Option<(Vec<CommunityMember>, usize)> {
    let v: serde_json::Value = serde_json::from_str(body).ok()?;
    let online_count = v.get("onlineCount").and_then(|x| x.as_u64()).unwrap_or(0) as usize;
    let mut members = Vec::new();
    for (key, is_online) in [("online", true), ("offline", false)] {
        if let Some(arr) = v.get(key).and_then(|x| x.as_array()) {
            for m in arr {
                let uid = m.get("uid").and_then(|x| x.as_str()).unwrap_or("").to_string();
                let handle = m.get("handle").and_then(|x| x.as_str()).unwrap_or("").to_string();
                if handle.is_empty() {
                    continue;
                }
                let raw_badge = m.get("equippedBadge").and_then(|x| x.as_str()).unwrap_or("");
                let raw_badges: Vec<String> = m
                    .get("badges")
                    .and_then(|x| x.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|v| v.as_str())
                            .map(|s| s.trim().to_string())
                            .filter(|s| !s.is_empty())
                            .collect()
                    })
                    .unwrap_or_default();
                members.push(CommunityMember {
                    uid,
                    handle,
                    role_label: m
                        .get("roleTitle")
                        .and_then(|x| x.as_str())
                        .unwrap_or("Member")
                        .to_string(),
                    role_color: m
                        .get("roleColor")
                        .and_then(|x| x.as_str())
                        .unwrap_or("#93C5FD")
                        .to_string(),
                    badge_id: map_worker_badge_key(raw_badge),
                    equipped_badge_raw: if raw_badge.trim().is_empty() {
                        None
                    } else {
                        Some(raw_badge.trim().to_string())
                    },
                    badges: raw_badges,
                    online: is_online || m.get("isOnline").and_then(|x| x.as_bool()).unwrap_or(false),
                    karma: m.get("karma").and_then(|x| x.as_u64()).unwrap_or(0) as u32,
                    uploads: m.get("approvedCount").and_then(|x| x.as_u64()).unwrap_or(0) as u32,
                    installs_received: m
                        .get("installsReceived")
                        .and_then(|x| x.as_u64())
                        .unwrap_or(0) as u32,
                    pfp_url: resolve_asset_url(
                        base_url,
                        m.get("pfpUrl").and_then(|x| x.as_str()),
                    ),
                    created_at: m
                        .get("createdAt")
                        .and_then(|x| x.as_str())
                        .unwrap_or("")
                        .to_string(),
                });
            }
        }
    }
    Some((members, online_count))
}

fn parse_worker_leaderboard_json(
    body: &str,
) -> (Vec<(String, u32, u32, u32)>, Vec<BadgeCatalogEntry>) {
    let Ok(v) = serde_json::from_str::<serde_json::Value>(body) else {
        return (Vec::new(), Vec::new());
    };
    let makers = v
        .get("makers")
        .and_then(|x| x.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|m| {
                    let uid = m.get("uid")?.as_str()?.to_string();
                    let karma = m.get("karma").and_then(|x| x.as_u64()).unwrap_or(0) as u32;
                    let uploads = m.get("approvedCount").and_then(|x| x.as_u64()).unwrap_or(0) as u32;
                    let installs = m.get("installsReceived").and_then(|x| x.as_u64()).unwrap_or(0) as u32;
                    Some((uid, karma, uploads, installs))
                })
                .collect()
        })
        .unwrap_or_default();

    let catalog = v
        .get("badgeCatalog")
        .and_then(|x| x.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|b| {
                    let id = b.get("id")?.as_str()?.trim().to_string();
                    if id.is_empty() {
                        return None;
                    }
                    let icon_key = b
                        .get("iconKey")
                        .and_then(|x| x.as_str())
                        .filter(|s| !s.trim().is_empty())
                        .map(|s| s.trim().to_string())
                        .unwrap_or_else(|| map_worker_badge_key(&id));
                    Some(BadgeCatalogEntry {
                        id,
                        name: b.get("name").and_then(|x| x.as_str()).unwrap_or("Badge").to_string(),
                        description: b
                            .get("description")
                            .and_then(|x| x.as_str())
                            .unwrap_or("")
                            .to_string(),
                        rarity: b
                            .get("rarity")
                            .and_then(|x| x.as_str())
                            .unwrap_or("common")
                            .to_string(),
                        icon_key,
                        bg_hex: b
                            .get("bgHex")
                            .and_then(|x| x.as_str())
                            .unwrap_or("#1E293B")
                            .to_string(),
                        border_hex: b
                            .get("borderHex")
                            .and_then(|x| x.as_str())
                            .unwrap_or("#60A5FA")
                            .to_string(),
                        text_hex: b
                            .get("textHex")
                            .and_then(|x| x.as_str())
                            .unwrap_or("#F8FAFC")
                            .to_string(),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    (makers, catalog)
}

fn parse_worker_requests_json(body: &str) -> Option<Vec<CommunityRequestItem>> {
    let v: serde_json::Value = serde_json::from_str(body).ok()?;
    let arr = v.get("requests")?.as_array()?;
    let mut out = Vec::with_capacity(arr.len());
    for r in arr {
        let id = r.get("id").and_then(|x| x.as_str()).unwrap_or("").to_string();
        let title = r.get("title").and_then(|x| x.as_str()).unwrap_or("").to_string();
        if id.is_empty() || title.is_empty() {
            continue;
        }
        out.push(CommunityRequestItem {
            id,
            title,
            game_tag: r.get("gameTag").and_then(|x| x.as_str()).unwrap_or("").to_string(),
            target_model: r
                .get("modelId")
                .and_then(|x| x.as_str())
                .unwrap_or("x20-pro")
                .replace('-', "_"),
            author: r
                .get("creator")
                .and_then(|c| c.get("handle"))
                .and_then(|x| x.as_str())
                .unwrap_or("Member")
                .to_string(),
            bounty_votes: r.get("upvotes").and_then(|x| x.as_u64()).unwrap_or(0) as u32,
            status: r.get("status").and_then(|x| x.as_str()).unwrap_or("open").to_string(),
        });
    }
    Some(out)
}

fn workshop_method(action: &str) -> &'static str {
    match action {
        "lounge:delete" | "item:comment:delete" => "DELETE",
        "lounge:react" => "PATCH",
        _ => "POST",
    }
}

fn parse_worker_comments_json(item_id: &str, body: &str) -> Option<Vec<CommunityItemComment>> {
    let v: serde_json::Value = serde_json::from_str(body).ok()?;
    let arr = v.get("comments")?.as_array()?;
    let mut out = Vec::with_capacity(arr.len());
    for c in arr {
        let id = c.get("id").and_then(|x| x.as_str()).unwrap_or("").trim().to_string();
        let text = c.get("body").and_then(|x| x.as_str()).unwrap_or("").to_string();
        if id.is_empty() {
            continue;
        }
        let creator = c.get("creator");
        let author_uid = creator
            .and_then(|u| u.get("uid"))
            .or_else(|| c.get("uid"))
            .and_then(|x| x.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let author = creator
            .and_then(|u| u.get("handle"))
            .and_then(|x| x.as_str())
            .unwrap_or("Member")
            .to_string();
        let role_label = creator
            .and_then(|u| u.get("roleTitle"))
            .and_then(|x| x.as_str())
            .unwrap_or("Member")
            .to_string();
        let role_color = creator
            .and_then(|u| u.get("roleColor"))
            .and_then(|x| x.as_str())
            .unwrap_or("#93C5FD")
            .to_string();
        let badge_id = map_worker_badge_key(
            creator
                .and_then(|u| u.get("equippedBadge"))
                .and_then(|x| x.as_str())
                .unwrap_or(""),
        );
        out.push(CommunityItemComment {
            id,
            item_id: c
                .get("itemId")
                .and_then(|x| x.as_str())
                .unwrap_or(item_id)
                .to_string(),
            author_uid,
            author,
            role_label,
            role_color,
            badge_id,
            body: text,
            created_at: c.get("createdAt").and_then(|x| x.as_str()).unwrap_or("").to_string(),
        });
    }
    Some(out)
}

fn workshop_response(response: WorkerHttpResponse) -> Result<serde_json::Value,String> {
    if !response.live_network { return Err("Could not reach the Voltgeist Workshop. Your draft is still here.".into()); }
    let body:serde_json::Value=serde_json::from_str(&response.body).unwrap_or_default();
    if !(200..300).contains(&response.status_code)||body["success"]!=true {
        return Err(body["error"]["message"].as_str().map(String::from).unwrap_or_else(||format!("Workshop request failed (HTTP {})",response.status_code)));
    }
    Ok(body)
}

fn submission_payload(kind:CommunityItemKind,title:&str,game:&str,model:&str,mode:&str,mut payload:serde_json::Value)->Result<serde_json::Value,String>{
    use CommunityItemKind::*;
    let category=match kind { FullSetups|Profiles=>"setup",Curves=>"curve",ScreenMedia=>"screen",RgbLighting=>"rgb",Vibration=>"vibration",Macros=>"macro",CuratedPacks=>"pack" };
    let model_id=match model {
        "dune"=>"dune-8k".into(),
        "x20_pro"|"x20"|"x05_pro"|"x10"|"x15"|"d10"|"generic_xinput"=>model.replace('_',"-"),
        _=>return Err("The Workshop does not accept this model yet. Export a local setup from Studio.".into()),
    };
    let native = mode=="native" && matches!(model,"x20_pro"|"x20");
    if !(native&&model=="x20_pro") && matches!(kind,ScreenMedia|RgbLighting|Vibration) {
        return Err("The Workshop requires an X20 Pro native profile for this category.".into());
    }
    let mut data=serde_json::json!({"title":title,"category":category,"modelId":model_id,
        "gameTags":[game],"connectionMode":if native {"native"}else{"pc-mode"}});
    let object=payload.as_object_mut().ok_or("Invalid setup data")?;
    if kind==ScreenMedia {
        let image=object.remove("mediaBase64").ok_or("Select a PNG or GIF first.")?;
        data["mediaType"]=object.remove("mediaType").ok_or("Missing media format")?;
        data["mediaBase64"]=image;
    }
    if !(native&&model=="x20_pro") {
        object.retain(|key,_|matches!(key.as_str(),"curves"|"remaps"|"macros"|"macroSettings"|"turboHz"|"invertY"|"swapSticks"));
    }
    data["payload"]=payload;
    Ok(data)
}

fn parse_worker_lounge_json(channel_id: &str, body: &str) -> Option<Vec<PublicChatMessage>> {
    let v: serde_json::Value = serde_json::from_str(body).ok()?;
    if v["channel"].as_str().is_some_and(|actual|actual!=channel_id){return None;}
    let arr = v.get("messages")?.as_array()?;
    let mut out = Vec::with_capacity(arr.len());
    for m in arr {
        let id = m.get("id").and_then(|x| x.as_str()).unwrap_or("").to_string();
        let text = m.get("body").and_then(|x| x.as_str()).unwrap_or("").to_string();
        if id.is_empty() {
            continue;
        }
        let creator = m.get("creator");
        let author_uid = creator
            .and_then(|c| c.get("uid"))
            .or_else(|| m.get("uid"))
            .and_then(|x| x.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let author = creator
            .and_then(|c| c.get("handle"))
            .and_then(|x| x.as_str())
            .unwrap_or("Member")
            .to_string();
        let role_label = creator
            .and_then(|c| c.get("roleTitle"))
            .and_then(|x| x.as_str())
            .unwrap_or("Member")
            .to_string();
        let role_color = creator
            .and_then(|c| c.get("roleColor"))
            .and_then(|x| x.as_str())
            .unwrap_or("#93C5FD")
            .to_string();
        let badge_id = map_worker_badge_key(
            creator
                .and_then(|c| c.get("equippedBadge"))
                .and_then(|x| x.as_str())
                .unwrap_or(""),
        );
        let mut reactions = BTreeMap::new();
        if let Some(obj) = m.get("reactions").and_then(|x| x.as_object()) {
            for (emoji, users) in obj {
                let count = users.as_array().map(|a| a.len() as u32).unwrap_or(0);
                if count > 0 {
                    reactions.insert(emoji.clone(), count);
                }
            }
        }
        out.push(PublicChatMessage {
            id,
            channel_id: m
                .get("channel")
                .and_then(|x| x.as_str())
                .unwrap_or(channel_id)
                .to_string(),
            author_uid,
            author,
            role_label,
            role_color,
            badge_id,
            avatar_verified: creator
                .and_then(|c| c.get("isOwner"))
                .and_then(|x| x.as_bool())
                .unwrap_or(false),
            body: text,
            sent_at: m.get("createdAt").and_then(|x| x.as_str()).unwrap_or("").to_string(),
            pinned: m.get("pinned").and_then(|x| x.as_bool()).unwrap_or(false),
            reply_to_author: m
                .get("replyToHandle")
                .and_then(|x| x.as_str())
                .map(|s| s.to_string()),
            reply_to_snippet: m
                .get("replyToBody")
                .and_then(|x| x.as_str())
                .map(|s| s.to_string()),
            reactions,
        });
    }
    Some(out)
}

#[derive(Debug, Clone)]
pub struct CommunityStore {
    pub worker: VoltgeistWorkerConfig,
    persist_path: Option<PathBuf>,
    items: Vec<CommunityItem>,
    chat: Vec<PublicChatMessage>,
    voted_pairs: HashSet<(String, String)>,
    installed_pairs: HashSet<(String, String)>,
    members: Vec<CommunityMember>,
    requests: Vec<CommunityRequestItem>,
    identity: Option<IdentityVaultProfile>,
    badge_catalog: Vec<BadgeCatalogEntry>,
    online_count: usize,
    last_live_sync: Option<Instant>,
    last_sync_ok: bool,
}

impl CommunityStore {
    pub fn in_memory() -> Self {
        let mut worker = VoltgeistWorkerConfig::default();
        worker.offline_mode = true;
        Self {
            worker,
            persist_path: None,
            items: Vec::new(),
            chat: Vec::new(),
            voted_pairs: HashSet::new(),
            installed_pairs: HashSet::new(),
            members: Vec::new(),
            requests: Vec::new(),
            identity: None,
            badge_catalog: Vec::new(),
            online_count: 0,
            last_live_sync: None,
            last_sync_ok: false,
        }
    }

    pub fn load_default() -> Self {
        Self::load_from_dir(&community_data_dir())
    }

    pub fn load_or_init() -> Self {
        Self::load_default()
    }

    pub fn load_from_dir(dir: &Path) -> Self {
        let path = dir.join("community_cache_v2.json");
        let existing_identity = load_existing_voltgeist_identity();
        if let Ok(raw) = fs::read_to_string(&path) {
            if let Ok(persisted) = serde_json::from_str::<PersistedCommunityState>(&raw) {
                let mut worker = VoltgeistWorkerConfig::default();
                let chosen_identity = match (existing_identity, persisted.identity) {
                    (Some(mut local), Some(cached)) if local.uid == cached.uid => {
                        local.badges = cached.badges;
                        local.equipped_badge = cached.equipped_badge;
                        local.role_label = cached.role_label;
                        local.pfp_url = cached.pfp_url;
                        local.karma = cached.karma;
                        local.uploads = cached.uploads;
                        local.installs_received = cached.installs_received;
                        Some(local)
                    }
                    (local, cached) => local.or(cached),
                };
                if let Some(ref id) = chosen_identity {
                    worker.account_uid = id.uid.clone();
                }
                return Self {
                    worker,
                    persist_path: Some(path),
                    items: persisted.items,
                    chat: persisted.chat,
                    voted_pairs: persisted.voted_pairs.into_iter().collect(),
                    installed_pairs: persisted.installed_pairs.into_iter().collect(),
                    members: persisted.members,
                    requests: persisted.requests,
                    identity: chosen_identity,
                    badge_catalog: persisted.badge_catalog,
                    online_count: 0,
                    last_live_sync: None,
                    last_sync_ok: false,
                };
            }
        }
        let mut worker = VoltgeistWorkerConfig::default();
        if let Some(ref id) = existing_identity {
            worker.account_uid = id.uid.clone();
        }
        Self {
            worker,
            persist_path: Some(path),
            items: Vec::new(),
            chat: Vec::new(),
            voted_pairs: HashSet::new(),
            installed_pairs: HashSet::new(),
            members: Vec::new(),
            requests: Vec::new(),
            identity: existing_identity,
            badge_catalog: Vec::new(),
            online_count: 0,
            last_live_sync: None,
            last_sync_ok: false,
        }
    }

    fn save(&self) -> Result<(), String> {
        let Some(path) = &self.persist_path else {
            return Ok(());
        };
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let state = PersistedCommunityState {
            items: self.items.clone(),
            chat: self.chat.clone(),
            voted_pairs: self.voted_pairs.iter().cloned().collect(),
            installed_pairs: self.installed_pairs.iter().cloned().collect(),
            identity: self.identity.clone(),
            requests: self.requests.clone(),
            members: self.members.clone(),
            badge_catalog: self.badge_catalog.clone(),
        };
        let bytes = serde_json::to_vec_pretty(&state).map_err(|e| e.to_string())?;
        fs::write(path, bytes).map_err(|e| e.to_string())
    }

    /// Synchronizes real catalog, members, leaderboard, requests, and general lounge
    /// directly from the live Cloudflare Worker (`api.voltgeist.app`).
    pub fn sync_from_cloudflare(&mut self, force: bool) -> bool {
        if self.worker.offline_mode {
            return false;
        }
        if !force {
            if let Some(last) = self.last_live_sync {
                if last.elapsed().as_secs() < 15 && self.last_sync_ok {
                    return true;
                }
            }
        }

        let base = if self.worker.base_url.trim().is_empty() {
            DEFAULT_WORKER_URL.to_string()
        } else {
            self.worker.base_url.trim_end_matches('/').to_string()
        };

        let mut any_ok = false;

        // Keep worker identity UID in sync with local vault so Cloudflare records live presence
        if let Some(ref id) = self.identity {
            if !id.uid.trim().is_empty() {
                self.worker.account_uid = id.uid.clone();
            }
        }

        // 0. Live Online Presence Heartbeat (registers current user UID + hwHash BEFORE reading roster)
        let env_pulse = build_worker_request(&self.worker, "GET", "/api/community/pulse", b"");
        let resp_pulse = execute_worker_request(&env_pulse, b"");
        if resp_pulse.live_network && (200..300).contains(&resp_pulse.status_code) {
            if let Ok(pv) = serde_json::from_str::<serde_json::Value>(&resp_pulse.body) {
                if let Some(cnt) = pv.get("onlineCount").and_then(|x| x.as_u64()) {
                    self.online_count = cnt as usize;
                }
            }
            any_ok = true;
        }

        // 1. Live Catalog
        let env_cat = build_worker_request(&self.worker, "GET", "/api/community/catalog?sort=trending", b"");
        let resp_cat = execute_worker_request(&env_cat, b"");
        if resp_cat.live_network && (200..300).contains(&resp_cat.status_code) {
            if let Some((items, online_count)) = parse_worker_catalog_json(&base, &resp_cat.body) {
                self.items = items;
                self.online_count = self.online_count.max(online_count);
                any_ok = true;
            }
        }

        // 2. Live Members + Leaderboard counts
        let env_mem = build_worker_request(&self.worker, "GET", "/api/community/members", b"");
        let resp_mem = execute_worker_request(&env_mem, b"");
        if resp_mem.live_network && (200..300).contains(&resp_mem.status_code) {
            if let Some((mut members, online_count)) = parse_worker_members_json(&base, &resp_mem.body) {
                let env_lb = build_worker_request(&self.worker, "GET", "/api/community/leaderboard?by=karma", b"");
                let resp_lb = execute_worker_request(&env_lb, b"");
                if resp_lb.live_network && (200..300).contains(&resp_lb.status_code) {
                    let (makers, catalog) = parse_worker_leaderboard_json(&resp_lb.body);
                    if !catalog.is_empty() {
                        self.badge_catalog = catalog;
                    }
                    for (uid, karma, uploads, installs) in makers {
                        if let Some(m) = members.iter_mut().find(|x| x.uid == uid) {
                            m.karma = karma;
                            m.uploads = uploads;
                            m.installs_received = installs;
                        }
                    }
                }
                // Ensure member karma reflects at least the sum of upvotes across their live items
                for m in &mut members {
                    let item_upvotes: u32 = self
                        .items
                        .iter()
                        .filter(|it| it.author.eq_ignore_ascii_case(&m.handle))
                        .map(|it| it.votes)
                        .sum();
                    if item_upvotes > m.karma {
                        m.karma = item_upvotes;
                    }
                }
                // Sync the active signed-in user's real owned badges, equipped badge, role & stats
                let mut found_self = false;
                if let Some(ref mut me) = self.identity {
                    for m in &mut members {
                        if (!me.uid.is_empty() && m.uid.eq_ignore_ascii_case(&me.uid))
                            || (me.uid.is_empty() && !me.handle.is_empty() && m.handle.eq_ignore_ascii_case(&me.handle))
                        {
                            found_self = true;
                            m.online = true;
                            me.uid = m.uid.clone();
                            me.handle = m.handle.clone();
                            me.role_label = m.role_label.clone();
                            me.role_color = m.role_color.clone();
                            me.badges = m.badges.clone();
                            me.equipped_badge = m.equipped_badge_raw.clone();
                            me.pfp_url = m.pfp_url.clone();
                            me.karma = m.karma;
                            me.uploads = m.uploads;
                            me.installs_received = m.installs_received;
                        }
                    }
                }
                // If user has a local ECDSA vault keypair that wasn't registered on D1 yet, register it now so every account appears in Members!
                if !found_self {
                    if let Some(mat) = load_vault_keypair() {
                        if !mat.private_key_pkcs8_b64.is_empty() && !mat.public_key_b64.is_empty() {
                            if self.register_keypair_on_worker(&mat).is_ok() {
                                let env_mem2 = build_worker_request(&self.worker, "GET", "/api/community/members", b"");
                                let resp_mem2 = execute_worker_request(&env_mem2, b"");
                                if resp_mem2.live_network && (200..300).contains(&resp_mem2.status_code) {
                                    if let Some((fresh_members, _)) = parse_worker_members_json(&base, &resp_mem2.body) {
                                        members = fresh_members;
                                    }
                                }
                            }
                        }
                    }
                }
                let live_members_online = members.iter().filter(|m| m.online).count();
                self.members = members;
                self.online_count = self.online_count.max(online_count).max(live_members_online);
                any_ok = true;
            }
        }

        // 3. Live Requests
        let env_req = build_worker_request(&self.worker, "GET", "/api/community/requests", b"");
        let resp_req = execute_worker_request(&env_req, b"");
        if resp_req.live_network && (200..300).contains(&resp_req.status_code) {
            if let Some(reqs) = parse_worker_requests_json(&resp_req.body) {
                self.requests = reqs;
                any_ok = true;
            }
        }

        // 4. Live Lounge (#general)
        let env_chat = build_worker_request(&self.worker, "GET", "/api/community/lounge?channel=general&limit=60", b"");
        let resp_chat = execute_worker_request(&env_chat, b"");
        if resp_chat.live_network && (200..300).contains(&resp_chat.status_code) {
            if let Some(msgs) = parse_worker_lounge_json("general", &resp_chat.body) {
                self.chat.retain(|m| !m.channel_id.eq_ignore_ascii_case("general"));
                self.chat.extend(msgs);
                any_ok = true;
            }
        }

        self.last_live_sync = Some(Instant::now());
        self.last_sync_ok = any_ok;
        if any_ok {
            let _ = self.save();
        }
        any_ok
    }

    /// Sends a lightweight presence pulse to Cloudflare Workers so the active desktop user
    /// stays marked online in the community roster and live count without full catalog reload.
    pub fn pulse_online(&mut self) -> usize {
        if self.worker.offline_mode {
            return 0;
        }
        if let Some(ref id) = self.identity {
            if !id.uid.trim().is_empty() {
                self.worker.account_uid = id.uid.clone();
            }
        }
        let env_pulse = build_worker_request(&self.worker, "GET", "/api/community/pulse", b"");
        let resp_pulse = execute_worker_request(&env_pulse, b"");
        if resp_pulse.live_network && (200..300).contains(&resp_pulse.status_code) {
            if let Ok(pv) = serde_json::from_str::<serde_json::Value>(&resp_pulse.body) {
                if let Some(cnt) = pv.get("onlineCount").and_then(|x| x.as_u64()) {
                    self.online_count = cnt as usize;
                }
            }
            if let Some(ref me) = self.identity {
                for m in &mut self.members {
                    if (!me.uid.is_empty() && m.uid.eq_ignore_ascii_case(&me.uid))
                        || (me.uid.is_empty() && !me.handle.is_empty() && m.handle.eq_ignore_ascii_case(&me.handle))
                    {
                        m.online = true;
                    }
                }
            }
            let live_members_online = self.members.iter().filter(|m| m.online).count();
            self.online_count = self.online_count.max(live_members_online);
        }
        self.online_count
    }

    pub fn fetch_channel_chat_live(&mut self, channel_id: &str) -> Vec<PublicChatMessage> {
        let ch = if channel_id.trim().is_empty() {
            "general"
        } else {
            channel_id.trim()
        };
        if !self.worker.offline_mode && !ch.starts_with("dm:") {
            let path = format!("/api/community/lounge?channel={ch}&limit=60");
            let env = build_worker_request(&self.worker, "GET", &path, b"");
            let resp = execute_worker_request(&env, b"");
            if resp.live_network && (200..300).contains(&resp.status_code) {
                if let Some(msgs) = parse_worker_lounge_json(ch, &resp.body) {
                    self.chat.retain(|m| !m.channel_id.eq_ignore_ascii_case(ch));
                    self.chat.extend(msgs);
                    let _ = self.save();
                }
            }
        }
        self.list_channel_chat(ch)
    }

    fn decorate_for(&self, account_id: &str, item: &CommunityItem) -> CommunityItem {
        let mut copy = item.clone();
        copy.voted_by_me = self
            .voted_pairs
            .contains(&(account_id.to_string(), item.id.clone()));
        copy.installed_by_me = self
            .installed_pairs
            .contains(&(account_id.to_string(), item.id.clone()));
        copy
    }

    pub fn list_items_live(
        &mut self,
        kind_filter: Option<&str>,
        account_id: &str,
    ) -> CommunityFeedResponse {
        self.sync_from_cloudflare(false);
        self.list_items(kind_filter, account_id)
    }

    pub fn list_items(
        &self,
        kind_filter: Option<&str>,
        account_id: &str,
    ) -> CommunityFeedResponse {
        let filter = kind_filter.map(|s| s.trim()).filter(|s| {
            !s.is_empty()
                && !s.eq_ignore_ascii_case("All")
                && !s.eq_ignore_ascii_case("All Creations")
        });
        let envelope = build_worker_request(
            &self.worker,
            "GET",
            "/api/community/catalog?sort=trending",
            b"",
        );
        let filter_kind = filter.and_then(CommunityItemKind::from_label);
        let items: Vec<CommunityItem> = self
            .items
            .iter()
            .filter(|item| match (filter, filter_kind) {
                (_, Some(target_kind)) => {
                    CommunityItemKind::from_label(&item.kind) == Some(target_kind)
                        || item.kind.eq_ignore_ascii_case(target_kind.label())
                }
                (Some(f), None) => item.kind.eq_ignore_ascii_case(f),
                (None, None) => true,
            })
            .map(|item| self.decorate_for(account_id, item))
            .collect();
        let total_items = items.len();
        let online_count = self
            .online_count
            .max(self.members.iter().filter(|m| m.online).count());
        CommunityFeedResponse {
            items,
            worker_url: envelope.url,
            sync_mode: if self.worker.offline_mode {
                "Offline Mode (Local Cache)".into()
            } else if self.last_sync_ok {
                "Live Cloudflare Workers + D1".into()
            } else {
                "Cloudflare Sync (Cached)".into()
            },
            total_items,
            dm_policy: "Cloudflare Workers Lounge & Channels".into(),
            online_count,
            members: self.members.clone(),
            requests: self.requests.clone(),
            identity: self.identity.clone(),
            badge_catalog: self.badge_catalog.clone(),
        }
    }

    fn register_keypair_on_worker(
        &self,
        mat: &crate::crypto::VaultKeyMaterial,
    ) -> Result<serde_json::Value, String> {
        if self.worker.offline_mode {
            return Err("Offline mode active".into());
        }
        let ch_env = build_worker_request(
            &self.worker,
            "GET",
            "/api/community/challenge?action=register",
            b"",
        );
        let ch_resp = execute_worker_request(&ch_env, b"");
        if !ch_resp.live_network || !(200..300).contains(&ch_resp.status_code) {
            return Err(format!("Could not fetch registration challenge (HTTP {})", ch_resp.status_code));
        }
        let ch_json: serde_json::Value =
            serde_json::from_str(&ch_resp.body).map_err(|e| e.to_string())?;
        let token = ch_json
            .get("challenge")
            .and_then(|c| c.get("token"))
            .and_then(|t| t.as_str())
            .ok_or_else(|| "Missing PoW token".to_string())?;
        let difficulty = ch_json
            .get("challenge")
            .and_then(|c| c.get("difficulty"))
            .and_then(|d| d.as_u64())
            .unwrap_or(2) as usize;
        let nonce = solve_pow_challenge(token, difficulty)
            .ok_or_else(|| "Could not solve PoW registration challenge".to_string())?;

        let ts_ms = now_unix_ms();
        let sig = sign_worker_payload(
            &mat.private_key_pkcs8_b64,
            &mat.uid,
            ts_ms,
            "profile:register",
            &mat.handle,
        )?;
        let body = serde_json::json!({
            "uid": mat.uid,
            "publicKey": mat.public_key_b64,
            "handle": mat.handle,
            "timestamp": ts_ms,
            "signature": sig,
            "pow": { "token": token, "nonce": nonce },
        })
        .to_string();
        let env = build_worker_request(
            &self.worker,
            "POST",
            "/api/community/profile/register",
            body.as_bytes(),
        );
        let resp = execute_worker_request(&env, body.as_bytes());
        if !resp.live_network {
            return Err("Workshop server unreachable".into());
        }
        let parsed: serde_json::Value =
            serde_json::from_str(&resp.body).unwrap_or_else(|_| serde_json::json!({}));
        if (200..300).contains(&resp.status_code) && parsed.get("success").and_then(|x| x.as_bool()).unwrap_or(false) {
            Ok(parsed)
        } else {
            let err_msg = parsed
                .get("error")
                .and_then(|e| e.get("message"))
                .and_then(|m| m.as_str())
                .unwrap_or("Handle registration rejected by server");
            Err(err_msg.to_string())
        }
    }

    pub fn get_local_identity(&self) -> Option<IdentityVaultProfile> {
        self.identity.clone().or_else(load_existing_voltgeist_identity)
    }

    pub fn claim_identity(&mut self, handle: &str) -> Result<IdentityVaultProfile, String> {
        let clean = handle.trim().trim_start_matches('@');
        if clean.len() < 3 || clean.len() > 20 {
            return Err("Handle must be between 3 and 20 characters (letters, numbers, _, ., -).".into());
        }
        if self.worker.offline_mode {return Err("Go online to claim a Workshop handle.".into());}
        if self.get_local_identity().is_some() {return Err("A profile is already registered on this device.".into());}
        let mat = generate_p256_keypair(clean)?;
        let mut profile = IdentityVaultProfile {
            uid: mat.uid.clone(),
            handle: clean.to_string(),
            role_label: "Registered Maker".into(),
            role_color: "#93C5FD".into(),
            badges: Vec::new(),
            equipped_badge: None,
            pfp_url: None,
            karma: 0,
            uploads: 0,
            installs_received: 0,
            recovery_key: "ECDSA P-256 Key Active in Local Vault".into(),
            vault_layers: mat.vault_paths.clone(),
        };

        let resp=self.register_keypair_on_worker(&mat)?;
        profile.vault_layers = crate::crypto::persist_vault_keypair(&mat.uid, clean, &mat.public_key_b64, &mat.private_key_pkcs8_b64);
        if profile.vault_layers.is_empty() {
            return Err("Handle registered, but the local vault could not be written. Check your storage permissions.".into());
        }
        if let Some(creator) = resp.get("creator") {
            if let Some(role) = creator.get("roleTitle").and_then(|x| x.as_str()) {
                profile.role_label = role.to_string();
            }
            if let Some(col) = creator.get("roleColor").and_then(|x| x.as_str()) {
                profile.role_color = col.to_string();
            }
            if let Some(arr) = creator.get("badges").and_then(|x| x.as_array()) {
                profile.badges = arr
                    .iter()
                    .filter_map(|v| v.as_str().map(|s| s.to_string()))
                    .collect();
            }
            profile.equipped_badge = creator
                .get("equippedBadge")
                .and_then(|x| x.as_str())
                .map(|s| s.to_string());
        }
        self.worker.account_uid = profile.uid.clone();
        self.identity = Some(profile.clone());
        let _ = self.sync_from_cloudflare(true);
        let _ = self.save();
        Ok(self.identity.clone().unwrap_or(profile))
    }

    pub fn update_picture(&mut self, uid: &str, png: &[u8]) -> Result<IdentityVaultProfile, String> {
        use base64::{engine::general_purpose::STANDARD,Engine};
        if self.identity.as_ref().map(|id| id.uid.as_str()) != Some(uid) {
            return Err("Reopen your Workshop profile before changing its picture.".into());
        }
        if self.worker.offline_mode || self.worker.base_url.trim_end_matches('/') != DEFAULT_WORKER_URL {
            return Err("Connect to the Voltgeist Workshop to sync this picture.".into());
        }
        if png.len() > 32768 || !png.starts_with(b"\x89PNG\r\n\x1a\n") {
            return Err("Choose a PNG up to 32 KiB.".into());
        }
        let check=crate::validate_avatar_bytes(png);
        if !check.ok || (check.width,check.height)!=(64,64) {return Err("Expected a 64 by 64 PNG.".into());}
        let body=serde_json::json!({"pfpBase64":STANDARD.encode(png),"pfpDeclaredType":"image/png"});
        let response=self.post_workshop("/api/community/profile/update","profile:update",&body)?;
        let creator=&response["creator"];
        if creator["uid"].as_str()!=Some(uid) || creator["pfpUrl"].as_str().is_none(){
            return Err("The Workshop did not confirm the new picture.".into());
        }
        let url=format!("{}/api/community/asset/{}?pfp=1&v={}",DEFAULT_WORKER_URL.trim_end_matches('/'),uid,now_unix_ms());
        let profile=self.identity.as_mut().ok_or("Profile unavailable")?;
        profile.pfp_url=Some(url.clone());
        let result=profile.clone();
        for member in &mut self.members {
            if member.uid==uid {member.pfp_url=Some(url.clone());}
        }
        self.save().map_err(|e|format!("Picture uploaded, local profile save failed: {e}"))?;
        Ok(result)
    }

    pub fn equip_badge(&mut self, badge_id: Option<&str>) -> Result<IdentityVaultProfile, String> {
        if self.worker.offline_mode {return Err("Go online to equip a badge.".into());}
        let target = badge_id
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let mat = load_vault_keypair().ok_or_else(|| {
            "No local ECDSA P-256 keypair found in your Voltgeist Vault. Claim or restore your handle first.".to_string()
        })?;
        if mat.private_key_pkcs8_b64.is_empty() {
            return Err("Your local identity vault does not contain a signing key.".into());
        }

        let uid = self
            .identity
            .as_ref()
            .map(|i| i.uid.clone())
            .filter(|u| !u.is_empty())
            .unwrap_or_else(|| mat.uid.clone());

        if let Some(ref want) = target {
            if let Some(ref me) = self.identity {
                if !me.badges.iter().any(|b| b == want) {
                    return Err(format!("You have not unlocked badge '{want}' yet."));
                }
            }
        }

        let body = serde_json::json!({
            "equippedBadge": target.clone()
        })
        .to_string();

        if !self.worker.offline_mode {
            let ts_ms = now_unix_ms();
            let sig = sign_worker_payload(
                &mat.private_key_pkcs8_b64,
                &uid,
                ts_ms,
                "profile:update",
                &body,
            )?;
            let env = build_ecdsa_worker_request(
                &self.worker,
                "POST",
                "/api/community/profile/update",
                &uid,
                ts_ms,
                &sig,
            );
            let resp = execute_worker_request(&env, body.as_bytes());
            workshop_response(resp)?;
        }

        let mapped_key = target
            .as_deref()
            .map(map_worker_badge_key)
            .unwrap_or_default();

        if let Some(ref mut me) = self.identity {
            me.equipped_badge = target.clone();
        }
        for m in &mut self.members {
            if m.uid.eq_ignore_ascii_case(&uid) {
                m.equipped_badge_raw = target.clone();
                m.badge_id = mapped_key.clone();
            }
        }
        let _ = self.save();
        self.identity
            .clone()
            .ok_or_else(|| "Identity unavailable".into())
    }

    fn post_workshop(&self, path: &str, action: &str, body: &serde_json::Value) -> Result<serde_json::Value,String> {
        let key = load_vault_keypair().ok_or("Claim your Workshop handle before posting.")?;
        if self.identity.as_ref().map(|me| &me.uid) != Some(&key.uid) {
            return Err("The current profile does not match the local identity. Reopen your profile.".into());
        }
        let raw = body.to_string();
        let ts = now_unix_ms();
        let sig = sign_worker_payload(&key.private_key_pkcs8_b64, &key.uid, ts, action, &raw)?;
        let method = workshop_method(action);
        let req = build_ecdsa_worker_request(&self.worker, method, path, &key.uid, ts, &sig);
        workshop_response(execute_worker_request(&req, raw.as_bytes()))
    }

    pub fn submit_wallpaper(&self, game: &str, image: String) -> Result<String, String> {
        let title = game.trim();
        if self.worker.offline_mode || self.identity.is_none() {
            return Err("Connect to Workshop and claim a handle before submitting.".into());
        }
        if title.is_empty() || title.encode_utf16().count()>100 || title.chars().any(char::is_control) {
            return Err("Select a game with a valid title.".into());
        }
        if image.len()>2_100_000 || !image.starts_with("UklGR") {
            return Err("Select a landscape image under 1.5 MiB after compression.".into());
        }
        self.publish(serde_json::json!({
            "category":"wallpaper","modelId":"dashboard","connectionMode":"desktop",
            "mediaType":"image","mediaBase64":image,"gameTags":[title],
            "title":format!("Wallpaper · {title}"),"description":format!("Dashboard artwork for {title}")
        }))
    }

    fn publish(&self, mut submission: serde_json::Value) -> Result<String,String> {
        let req = build_worker_request(&self.worker, "GET", "/api/community/challenge?action=submit", b"");
        let challenge = workshop_response(execute_worker_request(&req, b""))?;
        let token = challenge["challenge"]["token"].as_str().ok_or("Missing submission challenge")?;
        let difficulty = challenge["challenge"]["difficulty"].as_u64().ok_or("Missing challenge difficulty")?;
        let nonce = solve_pow_challenge(token, difficulty as usize).ok_or("Submission challenge timed out")?;
        submission["pow"] = serde_json::json!({"token": token,"nonce": nonce});
        let result = self.post_workshop("/api/community/submit", "item:submit", &submission)?;
        match result["item"]["status"].as_str() {
            Some("approved") => Ok("Published to the Voltgeist Workshop.".into()),
            Some("pending") => Ok("Submitted to the Workshop for moderator review.".into()),
            Some(status) => Ok(format!("Workshop submission status: {status}.")),
            None => Err("Workshop did not confirm the submission status. Check your profile before retrying.".into()),
        }
    }

    pub fn upload_item(
        &mut self,
        account_id: &str,
        kind_label: &str,
        title: &str,
        author: &str,
        game_tag: &str,
        payload_json: &str,
    ) -> CommunityActionResult {
        self.upload_item_for_model(
            account_id,
            kind_label,
            title,
            author,
            game_tag,
            payload_json,
            None,
            None,
        )
    }

    #[allow(clippy::too_many_arguments)]
    pub fn upload_item_for_model(
        &mut self,
        account_id: &str,
        kind_label: &str,
        title: &str,
        author: &str,
        game_tag: &str,
        payload_json: &str,
        target_model: Option<&str>,
        target_mode: Option<&str>,
    ) -> CommunityActionResult {
        let Some(kind) = CommunityItemKind::from_label(kind_label) else {
            return CommunityActionResult {
                ok: false,
                message: format!("Unknown community category '{kind_label}'"),
                item: None,
            };
        };
        let clean_title = title.trim();
        let clean_author = if author.trim().is_empty() {
            self.identity
                .as_ref()
                .map(|i| i.handle.as_str())
                .unwrap_or("Local Maker")
        } else {
            author.trim()
        };
        if clean_title.is_empty() {
            return CommunityActionResult {
                ok: false,
                message: "Item title cannot be empty".into(),
                item: None,
            };
        }
        if serde_json::from_str::<serde_json::Value>(payload_json).is_err() {
            return CommunityActionResult {
                ok: false,
                message: "Setup payload must be valid JSON".into(),
                item: None,
            };
        }

        let resolved_model = target_model
            .map(|m| m.trim().to_ascii_lowercase().replace('-', "_"))
            .filter(|m| !m.is_empty())
            .unwrap_or_else(|| "x20_pro".into());
        let resolved_mode = target_mode
            .map(|m| m.trim().to_ascii_lowercase())
            .filter(|m| m == "native" || m == "pc_mode")
            .unwrap_or_else(|| "native".into());

        if !self.worker.offline_mode {
            let payload = serde_json::from_str(payload_json).unwrap_or_default();
            let outcome = submission_payload(kind,clean_title,game_tag,&resolved_model,&resolved_mode,payload)
                .and_then(|data|self.publish(data));
            if outcome.is_ok() { self.last_live_sync = None; }
            return CommunityActionResult { ok: outcome.is_ok(), message: outcome.unwrap_or_else(|err|err), item: None };
        }
        let id = format!("local-{}", now_unix_string());
        let item = CommunityItem {
            id: id.clone(),
            kind: kind.label().into(),
            title: clean_title.into(),
            description: format!("Submission for {} ({}).", kind.label(), resolved_model.replace('_', " ").to_uppercase()),
            author: clean_author.into(),
            author_role: self
                .identity
                .as_ref()
                .map(|i| i.role_label.clone())
                .unwrap_or_else(|| "Maker".into()),
            author_badge_id: String::new(),
            author_avatar_badge: kind.label().to_uppercase(),
            target_model: resolved_model,
            target_mode: resolved_mode,
            game_tag: game_tag.trim().into(),
            featured: false,
            verified_count: 0,
            votes: 0,
            installs: 0,
            payload_json: payload_json.to_string(),
            created_at: now_unix_string(),
            voted_by_me: false,
            installed_by_me: false,
            asset_url: None,
            media_type: "none".into(),
        };
        self.items.insert(0, item.clone());
        let _ = self.save();
        CommunityActionResult {
            ok: true,
            message: format!("Saved '{}' locally. Go online to publish it.", item.title),
            item: Some(self.decorate_for(account_id, &item)),
        }
    }

    pub fn vote_item(&mut self, account_id: &str, item_id: &str) -> CommunityActionResult {
        let key = (account_id.to_string(), item_id.to_string());
        if self.voted_pairs.contains(&key) {
            let existing = self
                .items
                .iter()
                .find(|i| i.id == item_id)
                .map(|i| self.decorate_for(account_id, i));
            return CommunityActionResult {
                ok: false,
                message: "Single-vote anti-spam: this account/device already voted on this item."
                    .into(),
                item: existing,
            };
        }
        let Some(pos) = self.items.iter().position(|i| i.id == item_id) else {
            return CommunityActionResult {
                ok: false,
                message: format!("Community item '{item_id}' not found"),
                item: None,
            };
        };
        if !self.worker.offline_mode && !item_id.starts_with("local-") {
            let path=format!("/api/community/items/{item_id}/vote");
            if let Err(message)=self.post_workshop(&path,"item:vote",&serde_json::json!({"vote":1})){
                return CommunityActionResult{ok:false,message,item:None};
            }
            self.last_live_sync=None;
        }
        self.items[pos].votes = self.items[pos].votes.saturating_add(1);
        let author_name = self.items[pos].author.clone();
        if let Some(m) = self
            .members
            .iter_mut()
            .find(|m| m.handle.eq_ignore_ascii_case(&author_name))
        {
            m.karma = m.karma.saturating_add(1);
        }
        self.voted_pairs.insert(key);
        let decorated = self.decorate_for(account_id, &self.items[pos]);
        let _ = self.save();
        CommunityActionResult {
            ok: true,
            message: format!("Upvoted '{}' (1 vote per account/device)", decorated.title),
            item: Some(decorated),
        }
    }

    pub fn install_item(&mut self, account_id: &str, item_id: &str) -> CommunityActionResult {
        let Some(pos) = self.items.iter().position(|i| i.id == item_id) else {
            return CommunityActionResult {
                ok: false,
                message: format!("Community item '{item_id}' not found"),
                item: None,
            };
        };
        let key = (account_id.to_string(), item_id.to_string());
        if self.installed_pairs.contains(&key) {
            let decorated = self.decorate_for(account_id, &self.items[pos]);
            return CommunityActionResult {
                ok: true,
                message: format!("Applied '{}' to active setup", decorated.title),
                item: Some(decorated),
            };
        }
        // Record install against live Cloudflare Worker when online; server enforces
        // one install per user/device via item_installs and returns authoritative count.
        let mut synced_installs: Option<u32> = None;
        if !self.worker.offline_mode && item_id.starts_with("ITEM-") {
            let body = serde_json::json!({ "itemId": item_id }).to_string();
            let env = build_worker_request(&self.worker, "POST", "/api/community/install", body.as_bytes());
            let resp = execute_worker_request(&env, body.as_bytes());
            if resp.status_code >= 200 && resp.status_code < 300 {
                if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&resp.body) {
                    if let Some(cnt) = parsed
                        .get("item")
                        .and_then(|it| it.get("installs"))
                        .and_then(|n| n.as_u64())
                    {
                        synced_installs = Some(cnt as u32);
                    }
                }
            }
        }
        if let Some(authoritative) = synced_installs {
            self.items[pos].installs = authoritative;
        } else {
            self.items[pos].installs = self.items[pos].installs.saturating_add(1);
        }
        self.installed_pairs.insert(key);
        let decorated = self.decorate_for(account_id, &self.items[pos]);
        let _ = self.save();
        CommunityActionResult {
            ok: true,
            message: format!("Installed '{}' to active setup", decorated.title),
            item: Some(decorated),
        }
    }

    pub fn list_chat(&self) -> Vec<PublicChatMessage> {
        self.chat.clone()
    }

    pub fn list_channel_chat(&self, channel_id: &str) -> Vec<PublicChatMessage> {
        self.chat
            .iter()
            .filter(|m| m.channel_id.eq_ignore_ascii_case(channel_id))
            .cloned()
            .collect()
    }

    pub fn send_channel_message(
        &mut self,
        channel_id: &str,
        author: &str,
        body: &str,
        reply_to_author: Option<String>,
        reply_to_snippet: Option<String>,
    ) -> Result<Vec<PublicChatMessage>, String> {
        let trimmed = body.trim();
        if trimmed.is_empty() {
            return Err("Chat message cannot be empty".into());
        }
        if trimmed.chars().count() > 400 {
            return Err("Chat message must be 400 characters or fewer".into());
        }
        let clean_author = if author.trim().is_empty() {
            self.identity
                .as_ref()
                .map(|i| i.handle.as_str())
                .unwrap_or("You")
        } else {
            author.trim()
        };
        let target_channel = if channel_id.trim().is_empty() {
            "general".to_string()
        } else {
            channel_id.trim().to_string()
        };

        if !self.worker.offline_mode {
            if !matches!(target_channel.as_str(),"general"|"gamesir"|"easysmx"|"setups-help"|"screen-art"|"announcements"){
                return Err("Unknown public channel.".into());
            }
            let mut payload = serde_json::json!({"channel":target_channel,"body":trimmed});
            if let (Some(name),Some(text))=(&reply_to_author,&reply_to_snippet) {
                if let Some(msg)=self.chat.iter().rev().find(|m|m.channel_id==target_channel && &m.author==name && m.body.starts_with(text)){
                    payload["replyToId"]=serde_json::json!(msg.id);
                }
            }
            let sent=self.post_workshop("/api/community/lounge","lounge:post",&payload)?;
            if sent["message"]["channel"].as_str().is_some_and(|channel|channel!=target_channel){
                return Err("Workshop reported a different channel. Check your post before retrying.".into());
            }
            return Ok(self.fetch_channel_chat_live(&target_channel));
        }

        let equipped_icon = self
            .identity
            .as_ref()
            .and_then(|i| i.equipped_badge.as_deref())
            .map(map_worker_badge_key)
            .unwrap_or_default();

        let msg = PublicChatMessage {
            id: format!("msg-{}", now_unix_string()),
            channel_id: target_channel.clone(),
            author_uid: self.identity.as_ref().map(|i| i.uid.clone()),
            author: clean_author.into(),
            role_label: self
                .identity
                .as_ref()
                .map(|i| i.role_label.clone())
                .unwrap_or_else(|| "Maker".into()),
            role_color: self
                .identity
                .as_ref()
                .map(|i| i.role_color.clone())
                .filter(|c| !c.is_empty())
                .unwrap_or_else(|| "#60A5FA".into()),
            badge_id: equipped_icon,
            avatar_verified: false,
            body: trimmed.into(),
            sent_at: "Just now".into(),
            pinned: false,
            reply_to_author,
            reply_to_snippet,
            reactions: BTreeMap::new(),
        };
        self.chat.push(msg);
        if self.chat.len() > 200 {
            let drain = self.chat.len() - 200;
            self.chat.drain(0..drain);
        }
        let _ = self.save();
        Ok(self.list_channel_chat(channel_id))
    }

    // This controls discovery only. Cloudflare Access and the Worker authorize every admin request.
    pub fn admin_visible(&self) -> bool {
        if self.worker.offline_mode || self.worker.base_url.trim_end_matches('/') != DEFAULT_WORKER_URL {return false}
        let Some(key) = load_vault_keypair() else {return false};
        if self.identity.as_ref().map(|p| &p.uid) != Some(&key.uid) || !crate::crypto::vault_matches_key(&key) {return false}
        let req=build_worker_request(&self.worker,"GET","/api/community/members",b"");
        let response=execute_worker_request(&req,b"");
        if !response.live_network || response.status_code != 200 {return false}
        parse_worker_members_json(DEFAULT_WORKER_URL,&response.body).is_some_and(|(members,_)| {
            members.iter().any(|m| m.uid==key.uid && m.handle.eq_ignore_ascii_case(&key.handle)
              && matches!(m.role_label.trim().to_ascii_lowercase().as_str(),"verified owner"|"owner"|"admin"|"verified admin"|"administrator"))
        })
    }

    pub fn delete_message(&mut self, id: &str) -> Result<(), String> {
        if self.worker.offline_mode {
            return Err("Go online to delete a message.".into());
        }
        let clean = id.trim();
        if clean.is_empty() {
            return Err("Message ID is required.".into());
        }
        self.post_workshop("/api/community/lounge", "lounge:delete", &serde_json::json!({"messageId":clean}))?;
        self.chat.retain(|m| m.id != clean);
        let _ = self.save();
        Ok(())
    }

    pub fn list_item_comments(&self, item_id: &str) -> Result<Vec<CommunityItemComment>, String> {
        let clean = item_id.trim();
        if clean.is_empty() {
            return Ok(Vec::new());
        }
        if self.worker.offline_mode {
            return Ok(Vec::new());
        }
        let path = format!("/api/community/comments?itemId={clean}");
        let req = build_worker_request(&self.worker, "GET", &path, b"");
        let resp = execute_worker_request(&req, b"");
        if !resp.live_network || !(200..300).contains(&resp.status_code) {
            return Err(format!("Could not load comments (HTTP {})", resp.status_code));
        }
        Ok(parse_worker_comments_json(clean, &resp.body).unwrap_or_default())
    }

    pub fn add_item_comment(&self, item_id: &str, body: &str) -> Result<Vec<CommunityItemComment>, String> {
        let clean_item = item_id.trim();
        let trimmed = body.trim();
        if clean_item.is_empty() {
            return Err("Item ID is required.".into());
        }
        if trimmed.chars().count() < 2 {
            return Err("Comment must be at least 2 characters.".into());
        }
        if trimmed.chars().count() > 400 {
            return Err("Comment must be 400 characters or fewer.".into());
        }
        if self.worker.offline_mode {
            return Err("Go online to post a comment.".into());
        }
        self.post_workshop(
            "/api/community/comments",
            "item:comment",
            &serde_json::json!({ "itemId": clean_item, "body": trimmed }),
        )?;
        self.list_item_comments(clean_item)
    }

    pub fn delete_item_comment(&self, comment_id: &str) -> Result<(), String> {
        if self.worker.offline_mode {
            return Err("Go online to delete a comment.".into());
        }
        let clean = comment_id.trim();
        if clean.is_empty() {
            return Err("Comment ID is required.".into());
        }
        self.post_workshop(
            "/api/community/comments",
            "item:comment:delete",
            &serde_json::json!({ "commentId": clean }),
        )?;
        Ok(())
    }

    pub fn react_to_message(
        &mut self,
        message_id: &str,
        emoji: &str,
    ) -> Result<PublicChatMessage, String> {
        if !self.worker.offline_mode {
            let channel=self.chat.iter().find(|m|m.id==message_id).ok_or("Message no longer available")?.channel_id.clone();
            self.post_workshop("/api/community/lounge","lounge:react",&serde_json::json!({"messageId":message_id,"emoji":emoji}))?;
            return self.fetch_channel_chat_live(&channel).into_iter().find(|m|m.id==message_id).ok_or_else(||"Reaction sent. Refresh the channel.".into());
        }
        let Some(msg) = self.chat.iter_mut().find(|m| m.id == message_id) else {
            return Err(format!("Message '{message_id}' not found"));
        };
        let count = msg.reactions.entry(emoji.to_string()).or_insert(0);
        *count = count.saturating_add(1);
        let updated = msg.clone();
        let _ = self.save();
        Ok(updated)
    }

    pub fn set_online_mode(
        &mut self,
        online: bool,
        worker_url: Option<String>,
    ) -> WorkerHttpResponse {
        self.worker.offline_mode = !online;
        if let Some(url) = worker_url.filter(|u| !u.trim().is_empty()) {
            self.worker.base_url = url.trim().to_string();
        }
        if online {
            let ok = self.sync_from_cloudflare(true);
            WorkerHttpResponse {
                status_code: if ok { 200 } else { 0 },
                body: String::new(),
                live_network: ok,
                summary: if ok {
                    format!("Synced live from {}", self.worker.base_url)
                } else {
                    "Cloudflare server unreachable (showing local cache)".into()
                },
            }
        } else {
            WorkerHttpResponse {
                status_code: 0,
                body: String::new(),
                live_network: false,
                summary: "Offline mode active (local cache only)".into(),
            }
        }
    }

    pub fn send_public_chat(
        &mut self,
        author: &str,
        body: &str,
    ) -> Result<Vec<PublicChatMessage>, String> {
        self.send_channel_message("general", author, body, None, None)
    }
}

#[cfg(test)]
mod workshop_tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn server_rejection_is_not_a_local_success() {
        for status_code in [200,403,429] {
            let result=workshop_response(WorkerHttpResponse{live_network:true,status_code,
                body:json!({"success":false,"error":{"message":"Wait before posting"}}).to_string(),summary:String::new()});
            assert_eq!(result.unwrap_err(),"Wait before posting");
        }
    }
    #[test]
    fn publication_matches_worker_contract(){
        let setup=submission_payload(CommunityItemKind::FullSetups,"A setup","Test","x20_pro","native",json!({"rgb_mode":"Solid"})).unwrap();
        assert_eq!(setup["modelId"],"x20-pro");
        assert_eq!(setup["category"],"setup");
        assert_eq!(setup["payload"]["rgb_mode"],"Solid");
        let pc=submission_payload(CommunityItemKind::Curves,"A curve","Test","dune","pc_mode",json!({"curves":{},"rgb_mode":"Solid"})).unwrap();
        assert_eq!(pc["modelId"],"dune-8k");
        assert_eq!(pc["connectionMode"],"pc-mode");
        assert!(pc["payload"].get("rgb_mode").is_none());
        assert!(submission_payload(CommunityItemKind::ScreenMedia,"A","B","x20_pro","native",json!({})).is_err());
    }
    #[test]
    fn other_channels_cannot_replace_current_chat(){
        assert!(parse_worker_lounge_json("gamesir",r#"{"channel":"general","messages":[]}"#).is_none());
        assert!(parse_worker_lounge_json("easysmx",r#"{"channel":"easysmx","messages":[]}"#).is_some());
    }
    #[test]
    fn test_transport_refuses_all_writes() {
        let mut config = VoltgeistWorkerConfig::default();
        config.offline_mode = false;
        config.base_url = "http://127.0.0.1:1".into();
        for method in ["DELETE","PATCH","POST","PUT"] {
            let req = build_worker_request(&config,method,"/api/community/lounge", b"{}");
            let response = execute_worker_request(&req,b"{}");
            assert!(!response.live_network);
            assert!(response.summary.starts_with("Offline"));
        }
    }
    #[test]
    fn cached_roles_do_not_authorize_admin() {
        let mut store=CommunityStore::in_memory();
        store.worker.offline_mode=false;
        assert!(!store.admin_visible());
        let mut key=crate::crypto::generate_p256_keypair("Example").unwrap();
        assert!(crate::crypto::vault_matches_key(&key));
        key.uid="someone-else".into();
        assert!(!crate::crypto::vault_matches_key(&key));
    }
    #[test]
    fn deletion_requires_signed_confirmation() {
        assert_eq!(workshop_method("lounge:delete"), "DELETE");
        assert_eq!(workshop_method("item:comment:delete"), "DELETE");
        let mut store=CommunityStore::in_memory();
        let msg=store.send_public_chat("Alice","local sample").unwrap().pop().unwrap();
        assert!(store.delete_message(&msg.id).is_err());
        assert!(store.delete_item_comment("CMT-1").is_err());
        store.worker.offline_mode=false;
        assert!(store.delete_message(&msg.id).is_err());
        assert!(store.delete_item_comment("CMT-1").is_err());
        assert_eq!(store.list_chat().len(),1);
    }
    #[test]
    fn offline_registration_does_not_create_a_phantom_profile(){
        let mut store=CommunityStore::in_memory();
        assert!(store.claim_identity("Guest").is_err());
        assert!(store.identity.is_none());
    }
}
