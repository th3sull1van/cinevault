# Deploy CineVault on Oracle Cloud Always Free (Option 1)

Run **CineVault** 24/7 for free with your Google Drive library mounted via `rclone`, automatic Let's Encrypt HTTPS via **Caddy**, and **pre-configured Argon2id login** (zero public account signup).

> **Why Oracle Cloud Always Free?**
> - Up to **4 ARM OCPUs / 24 GB RAM / 200 GB SSD / 10 TB/month outbound traffic** (free permanently)
> - Runs `ffmpeg`, `ffprobe`, SQLite WAL, HLS remux (iOS Safari MKV), and WebP cache natively
> - Port `8096` stays bound to `127.0.0.1` (loopback only); only HTTPS (`443`) and HTTP redirect (`80`) are exposed

---

## 1. Create the Free VM on Oracle Cloud

1. Sign up at [cloud.oracle.com](https://www.oracle.com/cloud/free/).
2. Go to **Compute → Instances → Create Instance**:
   - **Image:** Ubuntu `24.04` (or `22.04`) Minimal / Standard
   - **Shape:** `VM.Standard.A1.Flex` (Ampere ARM — up to **4 OCPUs, 24 GB RAM**)
     - *If ARM is temporarily out of capacity in your region, choose `VM.Standard.E2.1.Micro` (AMD, Always Free) or retry later.*
   - **Boot Volume:** set to `100 GB`–`200 GB` (plenty of room for `rclone` VFS streaming cache + WebP thumbs)
   - **SSH Keys:** download the generated `.key` private key file!
3. Open **TCP ports `80` and `443`** in Oracle Cloud's virtual firewall:
   - On the instance page, click **Subnet → Default Security List → Add Ingress Rules**
   - **Source CIDR:** `0.0.0.0/0`
   - **IP Protocol:** `TCP`
   - **Destination Port Range:** `80,443`
   - *(Do **NOT** open port `8096` — Caddy handles HTTPS on `443` and proxies internally to `127.0.0.1:8096`.)*

---

## 2. Create a Free HTTPS Subdomain (DuckDNS)

1. Go to [duckdns.org](https://www.duckdns.org/) and sign in.
2. Pick a subdomain (e.g. `myvault.duckdns.org`), point it to your VM's **Public IPv4**, and copy your **DuckDNS token** (optional, lets the installer keep your IP updated via cron).
   - *(If you already own a domain, just add an `A` record pointing to your VM's Public IPv4.)*

---

## 3. Authorize Google Drive Locally (Windows)

Never type your Google password into a remote server. Generate an OAuth token locally in your Windows browser instead:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\rclone-auth-windows.ps1
```

Copy the single-line JSON block printed after browser authorization (`{"access_token":...}`).

> **Using folders inside Google Drive "Computers / Outros computadores"?**
> Open that synced folder (e.g. `Vídeos`) in the Google Drive web UI and copy its folder ID from the URL:
> `https://drive.google.com/drive/folders/<COPY_THIS_ID>`
> Paste it when the installer prompts for `root_folder_id`. Your Movies and TV Shows paths will then simply be `Filmes` and `Séries` (or whatever their subfolder names are inside `Vídeos`).

---

## 4. Run the 1-Command Installer over SSH

Connect to your VM from Windows PowerShell:

```powershell
ssh -i "C:\path\to\your-ssh-key.key" ubuntu@<PUBLIC_IP>
```

Then run:

```bash
curl -fsSL https://raw.githubusercontent.com/th3sull1van/cinevault/main/deploy/setup-oracle-ubuntu.sh -o setup.sh && bash setup.sh
```

The installer automatically:
- Installs `ffmpeg`, `fuse3`, `rclone`, **Caddy**, `iptables-persistent`, and **Bun**
- Clones CineVault and builds the production frontend (`web/dist`)
- Prompts for domain, login username/password (hashed with **Argon2id** `b64:...`), `rclone` token, optional `root_folder_id`, VFS cache size (`30G` default), Movies/Shows paths, and optional TMDB API key
- Writes `~/.config/rclone/rclone.conf` and `~/cinevault/.env` with strict `chmod 600`
- Configures `systemd` services (`rclone-gdrive`, `cinevault`, `caddy`), opens Ubuntu's `iptables` for `80`/`443` only, and verifies local health + auth status

Open `https://<your-domain>` and sign in with your configured username and password. On first login, open **Settings → Refresh Library** to index your mounted Google Drive.

---

## 5. Maintenance Commands

```bash
# Check service status
sudo systemctl status rclone-gdrive cinevault caddy

# Live logs
sudo journalctl -u cinevault -f
sudo journalctl -u rclone-gdrive -f

# Update CineVault to the latest GitHub commit
bash ~/cinevault/deploy/update.sh
```

### Disabling Login (Local / Private Use Only)
To disable login in any self-hosted instance, set `CINEVAULT_AUTH_ENABLED=false` in `.env` and restart the server (`sudo systemctl restart cinevault`).
