# Voltgeist model delivery
The static 360 gallery is a separate site. Publish the contents of Voltgeist-360 on Pages, or mount that directory at /controllers/ and embed its index page. No mesh files belong in that directory.

For optional desktop downloads, run node stage.mjs in pack-worker to check all hashes. With authorization, create the private R2 bucket voltgeist-finishes, run node stage.mjs --publish and deploy the Worker using npx wrangler deploy from this directory. Check that the API route has no conflicting owner before attaching it. Do not remove older hashes until the corresponding desktop versions are retired.

The Worker serves anyone who knows a pack URL. Hashes protect integrity, not confidentiality. Do not publish the Worker or its downloads if clients must be prevented from retaining the models. The full portable build works offline without the Worker. Missing packs require the Worker. Downloaded packs live in WebView Cache Storage and can be evicted.
