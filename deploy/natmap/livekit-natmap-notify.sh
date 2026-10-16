#!/bin/sh
set -eu

PUBLIC_IP="${1:?缺少 NATMap 公网地址}"
PUBLIC_PORT="${2:?缺少 NATMap 公网端口}"
PROTOCOL="${5:-UDP}"
SYNC_URL="${LIVEKIT_NATMAP_SYNC_URL:?请将 LIVEKIT_NATMAP_SYNC_URL 设置为家庭服务器的 NATMap 回调地址}"

PAYLOAD="$(printf '{"ip":"%s","port":%s,"protocol":"%s"}' \
    "$PUBLIC_IP" "$PUBLIC_PORT" "$PROTOCOL")"

log_message() {
    logger -t livekit-natmap-sync "$*" 2>/dev/null || true
}

attempt=1
while [ "$attempt" -le 3 ]; do
    if curl --fail --silent --show-error \
        --connect-timeout 5 \
        --max-time 10 \
        --header "Content-Type: application/json" \
        --header "X-NATMap-Token: ${NATMAP_SYNC_TOKEN:-}" \
        --data "$PAYLOAD" \
        "$SYNC_URL" >/dev/null; then
        log_message "已同步映射 ${PUBLIC_IP}:${PUBLIC_PORT}/${PROTOCOL}"
        exit 0
    fi

    log_message "第 ${attempt} 次同步失败：${PUBLIC_IP}:${PUBLIC_PORT}/${PROTOCOL}"
    sleep "$((attempt * 2))"
    attempt="$((attempt + 1))"
done

log_message "重试 3 次后仍同步失败"
exit 1
