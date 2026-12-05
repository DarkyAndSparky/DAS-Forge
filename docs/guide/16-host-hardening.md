# 16. Защита сервера (хоста)

Приложение защищает себя само (лимиты входа, баны, заголовки, отдельный порт админки), но если сервер под ним открыт, это не поможет. Эта глава — порядок первых 15 минут на новом сервере. Основа: разборы статей на Habr о первых минутах на VPS и о port knocking, плюс обсуждения под ними.

Главное правило: **сначала проверь вход по ключу во втором окне терминала, и только потом отключай пароль.** Запасной путь, если заперся, — VNC-консоль в панели хостера.

## 16.1. Сначала обновления и свой пользователь

1. При первом подключении сверь отпечаток ключа сервера с тем, что показывает консоль хостера: `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`. Это защита от подмены.
2. `apt update && apt full-upgrade -y`, перезагрузка, если попросит.
3. Заведи обычного пользователя (`adduser`, `usermod -aG sudo`). Имена `admin`, `user`, `ubuntu` боты перебирают первыми.

## 16.2. Вход по ключу

- Ключ: `ssh-keygen -t ed25519` **с парольной фразой**. Свой ключ на каждый сервер: утечка одного не открывает остальные.
- На Windows ключ лежит в `%USERPROFILE%\.ssh`; шифруй диск ноутбука администратора. Меняй ключи не реже раза в год.
- Для нескольких администраторов позже перейди на короткоживущие SSH-сертификаты.

## 16.3. Отключить пароли и root

Файл `/etc/ssh/sshd_config.d/00-hardening.conf` (префикс `00` важен: у хостеров бывает `50-cloud-init.conf` с `PasswordAuthentication yes`, а побеждает первое найденное значение):

```
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
MaxAuthTries 3
X11Forwarding no
```

Проверка: `sudo sshd -t`, затем `sudo systemctl restart ssh`, затем **`sudo sshd -T | grep -Ei 'password|kbdinteractive|permitroot'`**. Смотри итоговые значения, а не файл. Отключать нужно оба параметра: пароль может прийти и через keyboard-interactive.

## 16.4. Файрвол

```
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw limit OpenSSH
sudo ufw allow 443/tcp
sudo ufw enable
```

`limit` вместо `allow` блокирует адрес, открывший 6 и больше соединений за 30 секунд. Включай ufw **после** правила для SSH.

**Docker обходит ufw.** Порт `"9002:9002"` в compose открыт всему интернету, как бы ни был настроен ufw. Публикуй только так: `"127.0.0.1:9002:9002"`, наружу смотрит reverse-proxy. Наши `docker-compose.yml` так и сделаны, и тест `compose-ports` не даёт это сломать. Не публикуй порты, которые не нужны вообще (база данных, админ-порт).

## 16.5. Баны за перебор

- Вариант 1: fail2ban с `banaction = nftables-multiport` (не через ufw: связка ufw и fail2ban ломается), `backend = systemd`, `bantime = 1h`, `findtime = 10m`, `maxretry = 5`.
- Вариант 2: OpenSSH 9.8 и новее умеет `PerSourcePenalties` сам; на Ubuntu 24.04 версия 9.6, там этого нет (`ssh -V`).
- Разбан себя из консоли: `sudo fail2ban-client set sshd unbanip ВАШ_IP`.

## 16.6. Автоматические обновления

`sudo apt install unattended-upgrades`, затем `sudo dpkg-reconfigure -plow unattended-upgrades`. Ставятся только обновления безопасности, перезагрузка вручную.

## 16.7. Что закрыть от интернета совсем

Админку приложения (отдельный порт) и SSH лучше не показывать всему миру:

- **WireGuard** (или Nebula): SSH и админ-порт доступны только из туннеля. Без ключа порт молчит. Это самый надёжный вариант из обсуждаемых.
- **Белый список адресов** в приложении (список сетей админ-листенера) работает, если адреса стабильны. С мобильным интернетом неудобно.
- **Port knocking / fwknop** — необязательный дополнительный слой для SSH или VPN-порта. Это сетевой уровень (knockd, ipset), не замена ключам и не для публичного веб-приложения: браузер «постучаться» не умеет. Смена порта SSH и tarpit только убирают шум из логов и защиты не дают, сканеры находят любой порт за часы.

## 16.8. Итоговая проверка

| Что | Команда | Ожидаем |
|---|---|---|
| root закрыт | `ssh root@IP` | Permission denied |
| пароли выключены | `sudo sshd -T` | passwordauthentication no, kbdinteractiveauthentication no |
| файрвол | `sudo ufw status` | active, OpenSSH LIMIT |
| баны | `sudo fail2ban-client status` | jail sshd |
| лишние порты | `sudo ss -tlnp` | только свои службы, приложение на 127.0.0.1 |

Необязательно: параметры ядра `net.ipv4.conf.all.rp_filter=1`, `accept_redirects=0`, `accept_source_route=0`, `net.ipv4.tcp_syncookies=1`.

## 16.9. Для нескольких серверов

Не повторяй шаги руками: положи их в `cloud-init` или скрипт (Ansible, если серверов много), проверяй на тестовом сервере и держи бастион (jump host) перед закрытой сетью.
