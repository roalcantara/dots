# syntax=docker/dockerfile:1.7

# An Arch Linux (amd64) development container set up by mise bootstrap.
# Installs Arch's own mise package in base to reproduce the old-system-mise case (Omarchy).
# Images never receive secrets; only GITHUB_TOKEN, from a build secret, for GitHub API limits.
FROM archlinux:latest AS base

ARG TZ=America/Sao_Paulo
ARG TERM=xterm-256color
ARG BRANCH=main
# hadolint ignore=DL3064
ARG USERNAME=vscode
ARG GITHUB_REPO=roalcantara/dots

SHELL ["/bin/bash", "-o", "pipefail", "-c"]

# DisableSandbox: pacman 7's nested seccomp sandbox fails with EINVAL in amd64 emulation on Apple Silicon containers.
# Run before setting HOME=/home/$USERNAME so pacman never creates /home/$USERNAME/.cache owned by root before useradd.
RUN sed -i '/^\[options\]/a DisableSandbox' /etc/pacman.conf \
    && pacman -Syu --noconfirm --needed sudo git curl tzdata mise \
    && rm -rf /var/cache/pacman/pkg/* \
    && useradd -m -u 1000 -s /bin/bash "$USERNAME" \
    && echo "$USERNAME ALL=(ALL) NOPASSWD:ALL" > "/etc/sudoers.d/$USERNAME" \
    && chmod 0440 "/etc/sudoers.d/$USERNAME"

ENV CLICOLOR=1 \
    TZ=$TZ \
    TERM="$TERM" \
    COLORTERM=truecolor \
    USER="$USERNAME" \
    HOME="/home/$USERNAME" \
    GITHUB_REPO="$GITHUB_REPO" \
    BRANCH="$BRANCH" \
    PATH="/home/$USERNAME/.local/bin:/home/linuxbrew/.linuxbrew/bin:$PATH"

# Committed tree (sent by `mise run build --local` as a git archive)
FROM base AS local
USER $USERNAME
COPY --chown=$USERNAME:$USERNAME . /tmp/dots-src
RUN --mount=type=secret,id=github_token,uid=1000 \
    export GITHUB_TOKEN="$(cat /run/secrets/github_token 2>/dev/null || true)"; \
    git -C /tmp/dots-src init -b main \
    && git -C /tmp/dots-src add -A \
    && git -C /tmp/dots-src -c user.name=dots -c user.email=dots@local commit -qm local \
    && DOTS_REPO="file:///tmp/dots-src" bash /tmp/dots-src/distros/bootstrap.sh \
    && git -C "/home/$USERNAME/.local/share/dots" remote set-url origin "file:///home/$USERNAME/.local/share/dots" \
    && rm -rf /tmp/dots-src
WORKDIR /home/$USERNAME
SHELL ["/usr/bin/zsh", "-c"]
ENTRYPOINT ["/usr/bin/zsh", "-il"]

# GitHub branch: mise run build (the default)
FROM base AS remote
USER $USERNAME
RUN --mount=type=secret,id=github_token,uid=1000 \
    export GITHUB_TOKEN="$(cat /run/secrets/github_token 2>/dev/null || true)"; \
    curl -fsSL "https://raw.githubusercontent.com/${GITHUB_REPO}/${BRANCH}/install" -o /tmp/dots-install \
    && curl -fsSL "https://raw.githubusercontent.com/${GITHUB_REPO}/${BRANCH}/distros/bootstrap.sh" -o /tmp/dots-bootstrap.sh \
    && DOTS_INSTALL=/tmp/dots-install DOTS_REPO="https://github.com/${GITHUB_REPO}.git" DOTS_BRANCH="$BRANCH" \
       bash /tmp/dots-bootstrap.sh \
    && rm -f /tmp/dots-install /tmp/dots-bootstrap.sh
WORKDIR /home/$USERNAME
SHELL ["/usr/bin/zsh", "-c"]
ENTRYPOINT ["/usr/bin/zsh", "-il"]
