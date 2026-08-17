#!/usr/bin/env bash
# ============================================================
#  墨水屏上位机 - 一键启动脚本
#  解决 Ubuntu/Linux 下 Chrome/Edge 默认禁用 Web Bluetooth
#  导致 navigator.bluetooth 不存在的问题：
#  需以 --enable-features=WebBluetooth 参数启动浏览器
# ============================================================
set -e

cd "$(dirname "$0")/web"

echo "========================================"
echo " 墨水屏上位机启动中..."
echo "========================================"

# 1. 检查 Node 依赖
if [ ! -d node_modules ]; then
  echo "[1/3] 首次运行，安装依赖（可能需要几分钟）..."
  npm install --registry=https://registry.npmmirror.com
else
  echo "[1/3] 依赖已就绪"
fi

# 2. 检查并启动开发服务器
if curl -s -o /dev/null --max-time 2 http://localhost:5173/ 2>/dev/null; then
  echo "[2/3] 开发服务器已在运行 (http://localhost:5173)"
else
  echo "[2/3] 启动开发服务器..."
  nohup npm run dev > /tmp/epd-host-dev.log 2>&1 &
  # 等待服务器就绪
  for i in $(seq 1 30); do
    if curl -s -o /dev/null --max-time 1 http://localhost:5173/ 2>/dev/null; then
      break
    fi
    sleep 1
  done
  echo "     开发服务器已启动 (http://localhost:5173)"
fi

# 3. 选择浏览器并以启用 Web Bluetooth 的方式打开
# 优先 Edge（用户日常浏览器），其次 Chrome/Chromium
BROWSER=""
if [ -x /usr/bin/microsoft-edge-stable ]; then
  BROWSER=/usr/bin/microsoft-edge-stable
elif [ -x /usr/bin/microsoft-edge ]; then
  BROWSER=/usr/bin/microsoft-edge
elif [ -x /usr/bin/google-chrome-stable ]; then
  BROWSER=/usr/bin/google-chrome-stable
elif [ -x /usr/bin/google-chrome ]; then
  BROWSER=/usr/bin/google-chrome
elif [ -x /usr/bin/chromium-browser ]; then
  BROWSER=/usr/bin/chromium-browser
fi

if [ -n "$BROWSER" ]; then
  echo "[3/3] 使用 $BROWSER 打开（已启用 Web Bluetooth）..."
  # 后台打开，不阻塞脚本
  nohup "$BROWSER" --enable-features=WebBluetooth "http://localhost:5173" > /dev/null 2>&1 &
  sleep 2
else
  echo "[3/3] 未找到 Chrome/Edge，请手动打开浏览器访问 http://localhost:5173"
  echo "     注意：Linux 下需以 --enable-features=WebBluetooth 参数启动浏览器！"
fi

echo ""
echo "========================================"
echo " 已打开墨水屏上位机页面"
echo " 若浏览器未自动打开，请手动访问:"
echo "   http://localhost:5173"
echo "========================================"
