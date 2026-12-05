# Repository instructions for agents

- For every repository change you make, use a feature branch, push it, and open a pull request against `main`.
- Keep each feature to the smallest change that meets the request. Give each feature its own branch and pull request.
- The site is hosted on Cloudflare Pages. Every pushed branch gets a preview at `https://<branch>.deliciae.pages.dev`, where `<branch>` is the branch name in lowercase with `/` and other symbols replaced by `-` (for example `feature/seo-basics` → `https://feature-seo-basics.deliciae.pages.dev`). The exact link is also in the **Cloudflare Pages** check on the pull request.
- Add the preview URL to the pull request description. Wait for the Cloudflare Pages check to succeed and check that the preview is reachable. Share the pull request and preview links with the user, and explicitly ask them to verify the preview before merging. If deployment fails, report the failure and keep the pull request open.
