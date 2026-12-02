//! A workspace's plan limits storage: drive counts, and an upload that
//! would pass the workspace's storage is refused before it starts.

mod common;

use std::sync::Arc;

use ortus_core::auth::accounts::Role;
use ortus_core::instance::testing_auth::signed_in;
use ortus_core::plans::Limits;
use rust_web_server::test_client::TestClient;

#[test]
fn an_upload_past_the_workspace_storage_is_refused() {
    for (name, instance, _keep) in common::installations() {
        let token = signed_in(&instance, "olena@ministry.example", Role::Member);
        let client = TestClient::new(ortus_core::app(Arc::clone(&instance)));
        let start = |size: i64| {
            client
                .post("/api/v1/drive/uploads")
                .header("Cookie", &format!("ortus={token}"))
                .header("X-Requested-With", "ortus")
                .header("Content-Type", "application/json")
                .body_text(&format!(
                    r#"{{"parent":"","name":"plan-{size}.txt","size":{size},"mime":"text/plain"}}"#
                ))
                .send()
        };
        instance.set_limits(Limits {
            plan: "free".into(),
            storage_bytes: Some(1000),
            ..Limits::default()
        });
        let refused = start(1001);
        assert_eq!(403, refused.status(), "{name}: {}", refused.body_text());
        assert!(refused.body_text().contains("storage_full"), "{name}");
        assert_eq!(200, start(400).status(), "{name}: it fits");
        // Uploads under way count too: 400 more would pass 1000 with it.
        assert_eq!(200, start(500).status(), "{name}");
        assert_eq!(403, start(200).status(), "{name}: pending uploads count");
        instance.set_limits(Limits::none());
        assert_eq!(200, start(1_000_000).status(), "{name}: no limit");
    }
}
