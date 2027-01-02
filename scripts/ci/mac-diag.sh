D="$RUNNER_TEMP/diag"; mkdir -p "$D"; R="$HOME/Library/Logs/DiagnosticReports"
EL="$PWD/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron"; ls -la "$EL"
run(){ n=$1; shift; rm -f "$R"/*.ips; "$@" >"$D/$n.log" 2>&1 & P=$!; sleep 15; if kill -0 $P 2>/dev/null; then echo "== $n: VIVO"; screencapture -x "$D/$n.png"; sample $P 2 -file "$D/$n.sample" >/dev/null 2>&1; kill -9 $P; else wait $P; echo "== $n: MORREU $?"; fi; wait $P 2>/dev/null; tail -15 "$D/$n.log" | cut -c1-300; ls "$R" 2>/dev/null | head; sleep 2; }
mkdir -p "$RUNNER_TEMP/min"; echo '{"name":"min","main":"m.js"}' >"$RUNNER_TEMP/min/package.json"
cat >"$RUNNER_TEMP/min/m.js" <<'J'
const {app,BrowserWindow}=require('electron');app.whenReady().then(()=>{console.log('ready');new BrowserWindow().loadURL('data:text/html,oi').then(()=>console.log('loaded'))})
J
for v in acento ascii; do
  rm -rf release; X=(); [ $v = ascii ] && X=("-c.productName=Obra na Mao Desktop" "-c.mac.extendInfo.CFBundleDisplayName=Obra na Mão Desktop")
  CSC_FOR_PULL_REQUEST=true npx electron-builder --mac dir --arm64 --publish never -c.mac.identity=- -c.mac.hardenedRuntime=false "${X[@]}" 2>&1 | tail -3
  B=$(find release/mac-arm64/*.app/Contents/MacOS -type f | head -1); echo "$B"
  plutil -p "$(dirname "$B")/../Info.plist" | grep -i name
  run "$v" "$B" --enable-logging=stderr
done
find "$HOME/Library/Application Support" -maxdepth 3 -iname '*obra*' | head
