D="$RUNNER_TEMP/diag"; mkdir -p "$D"; R="$HOME/Library/Logs/DiagnosticReports"
EL="$PWD/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron"; ls -la "$EL"
run(){ n=$1; shift; rm -f "$R"/*.ips; "$@" >"$D/$n.log" 2>&1 & P=$!; sleep 15; if kill -0 $P 2>/dev/null; then echo "== $n: VIVO"; screencapture -x "$D/$n.png"; sample $P 2 -file "$D/$n.sample" >/dev/null 2>&1; kill -9 $P; else wait $P; echo "== $n: MORREU $?"; fi; wait $P 2>/dev/null; tail -15 "$D/$n.log" | cut -c1-300; ls "$R" 2>/dev/null | head; sleep 2; }
mkdir -p "$RUNNER_TEMP/min"; echo '{"name":"min","main":"m.js"}' >"$RUNNER_TEMP/min/package.json"
cat >"$RUNNER_TEMP/min/m.js" <<'J'
const {app,BrowserWindow}=require('electron');app.whenReady().then(()=>{console.log('ready');new BrowserWindow().loadURL('data:text/html,oi').then(()=>console.log('loaded'))})
J
run vazio "$EL" "$RUNNER_TEMP/min"
run obra-solto "$EL" .
cat >/tmp/trace.cjs <<'J'
const fs=require('fs'),M=require('module'),e=require('electron'),log=m=>fs.writeSync(2,'T '+m+'\n');
const L=M._load;let d=0;M._load=function(r,p){if(d<2&&/^\.|services/.test(r))log('req '+r);d++;try{return L.apply(this,arguments)}finally{d--}};
const w=(o,k,n)=>{const f=o[k];if(typeof f==='function')try{o[k]=function(...a){log(n+'.'+k+' '+String(a[0]).slice(0,80));return f.apply(this,a)}}catch{}};
for(const k of ['encryptString','decryptString','isEncryptionAvailable'])w(e.safeStorage,k,'safeStorage');
for(const k of ['setPath','requestSingleInstanceLock','setLoginItemSettings','quit','relaunch','exit'])w(e.app,k,'app');
for(const k of ['setApplicationMenu'])w(e.Menu,k,'Menu');
for(const k of ['ready','browser-window-created','web-contents-created','render-process-gone','child-process-gone','before-quit','will-quit'])e.app.on(k,(...a)=>log('ev '+k+' '+JSON.stringify(a[2]||'')));
process.on('exit',c=>log('exit '+c));let n=0;setInterval(()=>log('tick '+ ++n),500);
J
run obra-trace "$EL" -r /tmp/trace.cjs .
for id in null -; do
  rm -rf release; CSC_FOR_PULL_REQUEST=true npx electron-builder --mac dir --arm64 --publish never -c.mac.identity=$id >/dev/null 2>&1
  B=$(find release/mac-arm64/*.app/Contents/MacOS -type f | head -1); codesign -dv "$B" 2>&1 | head -4
  run "pacote-$id" "$B" --enable-logging=stderr --v=0
  run "pacote-$id-perfilnovo" "$B" --enable-logging=stderr --user-data-dir="$RUNNER_TEMP/ud$id"
done
find "$HOME/Library/Application Support" -maxdepth 3 -iname '*obra*' | head
