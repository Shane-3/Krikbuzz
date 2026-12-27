# Deployment guide

How to release a new version of Krikbuzz Live, check it, repair it, and set it up on a new server. Why it runs this way is in [ARCHITECTURE.md](ARCHITECTURE.md), section 9.

| What | Where |
|---|---|
| Live link | https://16-4-133-124.sslip.io |
| Server | One AWS `t4g.small` in Mumbai: Ubuntu 24.04, ARM, 2 GB memory, 20 GB disk |
| Code on the server | `~/krikbuzz` |
| Settings and secrets | `~/krikbuzz/deploy/.env`, on the server only, never in Git |
| What runs | `deploy/compose.yml`: Caddy (HTTPS), `app1` and `app2`, PostgreSQL, Redis, a daily backup |

Commands marked **computer** run in Git Bash on your own machine. All others run on the server.

## Where to deploy

**It is deployed already, on AWS, and stays there until 31 January 2027.** There is nothing to deploy again for the submission. For a new version, use the next section.

The app needs one machine that never sleeps, because it bowls a ball every 2.5 seconds and holds a WebSocket open for each fan. Any Linux server with Docker, 2 GB of memory and a public address will do; only the steps in the console differ.

| Place | Use it? |
|---|---|
| AWS `t4g.small` | Yes, in use now. The server is free until 31 December 2027; the address and the disk cost about $7 in all until 31 January, by our estimate |
| Google Cloud trial | The second choice, for a first-time customer: the same steps, with $300 of credit for 90 days |
| Vercel, Netlify or other serverless functions | No. The match needs a process that does not end |
| Render free plan | No. It sleeps after 15 minutes without visitors, and its free database is deleted after 30 days |

## Release a new version

1. **Computer.** Check, commit and push. Wait until the "check" job is green in the Actions tab on GitHub.

   ```bash
   npm run check
   git push
   ```

2. **Computer.** Sign in to the server.

   ```bash
   ssh -i ~/.ssh/krikbuzz.pem ubuntu@16.4.133.124
   ```

3. Get the code and release it.

   ```bash
   cd ~/krikbuzz && git pull --ff-only && sh deploy/release.sh
   ```

   The script builds the image, restarts `app1`, waits until it is healthy, and then does the same with `app2`. The match goes on, and fans reconnect and get every ball they missed. Database migrations run by themselves when an app starts.

4. Check that all is well. The last lines of the script must show `app1`, `app2`, `postgres` and `redis` as `healthy`. Then:

   ```bash
   curl https://16-4-133-124.sslip.io/api/health    # {"status":"ok"}
   ```

   Open the live link too, and see that the score moves. The app can answer while the match stands still.

If the build fails, nothing was restarted and the old version is still running. If `app1` does not become healthy, the script stops there and `app2` goes on with the old version. Read the log of `app1`, then go back as below.

## Go back to an older version

```bash
cd ~/krikbuzz
git log --oneline -10              # find the last good commit
git checkout <commit> && sh deploy/release.sh
```

When the fault is corrected and pushed: `git checkout main && git pull --ff-only && sh deploy/release.sh`.

The database does not go back. A migration that has run stays.

## Change a setting or a key

Edit the file, then release. The apps read it only when they start.

```bash
nano ~/krikbuzz/deploy/.env
sh ~/krikbuzz/deploy/release.sh
```

| Variable | Needed | What to know |
|---|---|---|
| `SITE_HOST` | Yes | The name in the live link, without `https://`. Caddy gets the certificate for it |
| `POSTGRES_PASSWORD` | Yes | Used only when the database is first created. Do not change it here later: the apps could no longer sign in |
| `JWT_SECRET` | Yes | At least 32 characters. A new one signs everyone out and ends wicket notifications |
| `GEMINI_API_KEY` | No | From https://aistudio.google.com/apikey, on the free plan. Without it, commentary uses the prepared lines, Ask knows only common questions, and only the local filter checks chat |
| `AI_COMMENTARY_DAILY`, `AI_COMMENTARY_SECOND_DAILY`, `AI_COMMENTARY_OPEN_DAILY` | No | The most calls a day for each of the three commentary models: 400, 450 and 14000. 0 turns a model off; 0 for the first two leaves only the open one |
| `AI_SUMMARY_DAILY`, `AI_ASK_DAILY`, `AI_MODERATION_DAILY` | No | The same for innings summaries, Ask and chat: 80, 3000 and 7000 |

## When something is wrong

Run these in `~/krikbuzz/deploy`.

| What you see | What to do |
|---|---|
| You want to know what runs | `docker compose ps` |
| An app has errors | `docker compose logs --since 10m app1 app2` |
| "Gemini answered 503" or "429" in the log | Nothing. A model is busy or its free limit is reached, and a prepared line was used |
| The page does not open, or its certificate is refused | `docker compose logs --tail 50 caddy`. Check that ports 80 and 443 are open in AWS |
| SSH does not connect | Your home address has probably changed. In AWS, open the security group and set the source of the SSH rule to "My IP" |
| The disk is full (`df -h /`) | `docker image prune -f` removes old images that nothing uses |
| The server has restarted | Nothing. Everything starts again by itself |

GitHub looks at the live link about every 15 minutes (the "watch" job) and sends an email if it is down or the match stands still.

## Backups

A dump is written each day and kept for 7 days, in a Docker volume on the same server. If the server is lost, so are the dumps, so keep a copy elsewhere. A dump holds email addresses and password hashes: do not share it or put it in Git.

**Computer.** Copy the dump of Sunday to your machine:

```bash
ssh -i ~/.ssh/krikbuzz.pem ubuntu@16.4.133.124 \
  'cd ~/krikbuzz/deploy && docker compose exec -T backup cat /backups/krikbuzz-Sun.dump' > krikbuzz-Sun.dump
```

**Restore.** This replaces everything in the database with the dump, and the site is down for a moment. If the restore fails, nothing is changed.

```bash
cd ~/krikbuzz/deploy
docker compose exec -T backup ls -l /backups
docker compose stop app1 app2
docker compose exec -T backup pg_restore -d krikbuzz --clean --if-exists --single-transaction --exit-on-error /backups/krikbuzz-Sun.dump
docker compose start app1 app2
```

## Set up a new server

1. **AWS.** Launch an instance: Ubuntu 24.04, **64-bit (Arm)**, `t4g.small`, a 20 GB gp3 disk, and a key pair. Under advanced details, set the credit specification to **Standard**, so that a heavy load cannot cost extra.
2. **Address.** Allocate an Elastic IP and associate it with the instance.
3. **Firewall.** In the security group, allow TCP 22 from "My IP", and TCP 80, TCP 443 and UDP 443 from anywhere. Nothing else: PostgreSQL and Redis have no public port.
4. **Cost.** Set a monthly budget with an email alert. The address and the disk are not free.
5. **Swap and Docker.** Sign in with SSH, then:

   ```bash
   sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
   echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
   curl -fsSL https://get.docker.com | sudo sh
   sudo usermod -aG docker ubuntu
   exit
   ```

6. **Code and secrets.** Sign in again, so that the new group counts. This makes the secrets on the server, so nobody sees them:

   ```bash
   git clone https://github.com/Shane-3/Krikbuzz.git ~/krikbuzz && cd ~/krikbuzz
   umask 077
   echo "SITE_HOST=$(curl -s https://checkip.amazonaws.com | tr . -).sslip.io" > deploy/.env
   echo "POSTGRES_PASSWORD=$(openssl rand -hex 32)" >> deploy/.env
   echo "JWT_SECRET=$(openssl rand -hex 32)" >> deploy/.env
   echo "GEMINI_API_KEY=" >> deploy/.env
   umask 022
   nano deploy/.env    # add the Gemini key
   ```

   `sslip.io` is a free service that gives any address a name. With a domain of your own, point it at the server and put it in `SITE_HOST`.

7. **Start.** `sh deploy/release.sh`. The first build takes some minutes, and the certificate comes a moment after it.
8. **Data.** To move the old match and accounts, copy a dump to the server, put it in place with `docker compose cp krikbuzz-Sun.dump backup:/backups/` from `~/krikbuzz/deploy`, and restore it as above.
9. **Admin.** On a new database, sign up on the page, then in `~/krikbuzz/deploy`:

   ```bash
   docker compose exec postgres psql -U krikbuzz -d krikbuzz -c "UPDATE users SET role = 'admin' WHERE email = 'you@example.com'"
   ```

10. **Links.** Put the new address in `.github/workflows/watch.yml`, `README.md` and this guide.

## Rehearse on your own computer

With Docker running and ports 80 and 443 free, the whole setup also runs on a computer, so a risky step can be tried there first. Do this in a new clone, never in your working folder, and set the project name in **every** terminal you use. Without it, the setup has the same name as the development database and would take it over.

```bash
export COMPOSE_PROJECT_NAME=krikbuzz-rehearsal
```

Put `SITE_HOST=localhost` in `deploy/.env`, run `sh deploy/release.sh`, and open https://localhost. The browser warns about the certificate, because it is a local one. To remove it all: `cd deploy && docker compose down -v`.

On 27 December 2026 this was done for steps 6 to 9 of a new server, a restore from a good and from a broken dump, going back to an older version and forward again, and a release with a wrong setting. The site answered every request during the releases.

## Until 31 January 2027

Keep the instance running and the Elastic IP associated. After that date, terminate the instance and release the address, or both go on costing money.
