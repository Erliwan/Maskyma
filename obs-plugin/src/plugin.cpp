#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif

#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <bcrypt.h>
#include <obs-module.h>
#include <obs-frontend-api.h>
#include <atomic>
#include <mutex>
#include <string>
#include <thread>
#include <list>
#include <sstream>
#include <algorithm>
#include <cctype>
#include <condition_variable>
#include <chrono>
#include <cstdint>
#include <fstream>
#include <iomanip>
#include <cstring>

#pragma comment(lib, "ws2_32.lib")
#pragma comment(lib, "bcrypt.lib")

OBS_DECLARE_MODULE()
OBS_MODULE_USE_DEFAULT_LOCALE("maskyma-obs", "en-US")
MODULE_EXPORT const char *obs_module_description(void) { return "Maskyma native OBS bridge"; }

static std::atomic<bool> running{false};
static std::thread server_thread;
static std::mutex state_mutex;
static std::string snapshot = R"({"settings":{"showNames":true,"portraitSize":260,"portraitGap":16,"highlightSpeaker":true},"users":[]})";
static constexpr int PORT = 17891;
static constexpr size_t MAX_REQUEST_BYTES = 2 * 1024 * 1024;
static std::mutex origin_mutex;
static std::string trusted_origin;
static std::string bridge_secret;
static std::condition_variable state_cv;
static uint64_t state_revision = 0;
static std::atomic<bool> foundry_seen{false};
static HWND config_hwnd = nullptr;
static HWND foundry_status_hwnd = nullptr;

static const char *overlay_html = R"HTML(<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent!important;font-family:Arial,sans-serif}
#root{position:absolute;inset:0;display:flex;align-items:flex-end;justify-content:center;padding:20px;box-sizing:border-box}
.row{display:flex;align-items:flex-end;justify-content:center}.row.vertical{flex-direction:column}
.p{position:relative;transition:transform .16s ease,opacity .16s ease;transform-origin:bottom center}
.p.speaking{transform:scale(1.08) translateY(-8px);z-index:2}
.img{display:block;width:var(--size);height:var(--size);object-fit:contain;filter:drop-shadow(0 0 var(--halo) var(--color))}
.name{text-align:center;color:#fff;font-weight:700;font-size:22px;text-shadow:0 2px 5px #000,0 0 3px #000;margin-top:-8px;white-space:nowrap}
</style></head><body><div id="root"></div><script>
const route=location.pathname;
let es,last='',pending='',renderToken=0;
const imageCache=new Map();
const preload=src=>{
 if(!src)return Promise.resolve();
 if(imageCache.has(src))return imageCache.get(src);
 const p=new Promise(resolve=>{const i=new Image();i.onload=()=>resolve();i.onerror=()=>resolve();i.src=src;});
 imageCache.set(src,p); return p;
};
const esc=s=>String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function render(d){
 // Heartbeats refresh connectivity without changing the displayed portraits.
 const sig=JSON.stringify([route,d.users,d.settings]);
 if(sig===pending)return;
 if(sig===last){pending='';renderToken++;return;}
 pending=sig;
 const token=++renderToken;
 let u=d.users||[], s=d.settings||{}, mode='all';
 if(route.endsWith('/players'))mode='players'; else if(route.endsWith('/gm'))mode='gm'; else if(route.endsWith('/speaker'))mode='speaker';
 if(mode==='gm')u=u.filter(x=>x.isGM); if(mode==='players')u=u.filter(x=>!x.isGM); if(mode==='speaker')u=u.filter(x=>x.isSpeaking);
 let size=Number(s.portraitSize||260), gap=Number(s.portraitGap??16), orient='horizontal';
 if(mode==='players'){size=Number(s.playersPortraitSize||size);gap=Number(s.playersPortraitGap??gap);orient=s.playersOrientation||'horizontal'}
 if(mode==='gm')size=Number(s.gmPortraitSize||size); if(mode==='speaker')size=Number(s.speakerPortraitSize||size);
 const names=s.showNames!==false, hi=s.highlightSpeaker!==false;
 // Keep the current overlay visible until every replacement portrait has
 // either loaded or failed. This avoids a one-frame/one-second blank flash
 // when Foundry switches to an image the OBS browser has not cached yet.
 await Promise.all(u.map(x=>preload(x.isSpeaking?(x.speakingImage||x.idleImage):x.idleImage)));
 if(token!==renderToken)return;
 pending='';last=sig;
 root.innerHTML='<div class="row '+(orient==='vertical'?'vertical':'')+'" style="gap:'+gap+'px">'+u.map(x=>{
  const img=x.isSpeaking?(x.speakingImage||x.idleImage):x.idleImage;
  const halo=(x.isSpeaking&&x.haloEnabled!==false)?Math.max(0,Math.round((x.haloIntensity||0)/100*24)):0;
  return '<div class="p '+(hi&&x.isSpeaking?'speaking':'')+'" style="--size:'+size+'px;--color:'+esc(x.haloColor||'#50beff')+';--halo:'+halo+'px"><img class="img" src="'+esc(img)+'">'+(names?'<div class="name">'+esc(x.name)+'</div>':'')+'</div>'
 }).join('')+'</div>';
}
async function sync(){try{const r=await fetch('/api/state',{cache:'no-store'});render(await r.json())}catch{}}
function connect(){try{es=new EventSource('/events');es.onmessage=e=>{try{render(JSON.parse(e.data))}catch{}};es.onerror=()=>{try{es.close()}catch{};setTimeout(connect,1000)}}catch{setTimeout(connect,1000)}}
sync();connect();setInterval(sync,2000);
</script></body></html>)HTML";

static std::string header_value(const std::string &req, const std::string &name) {
    std::string needle = name + ":";
    size_t pos = 0;
    while (pos < req.size()) {
        size_t end = req.find("\r\n", pos);
        if (end == std::string::npos) end = req.size();
        std::string line = req.substr(pos, end-pos);
        if (line.size() >= needle.size()) {
            bool match = true;
            for (size_t i=0;i<needle.size();++i) if (std::tolower((unsigned char)line[i]) != std::tolower((unsigned char)needle[i])) { match=false; break; }
            if (match) {
                std::string v=line.substr(needle.size());
                while(!v.empty() && (v.front()==' ' || v.front()=='\t')) v.erase(v.begin());
                while(!v.empty() && (v.back()==' ' || v.back()=='\t')) v.pop_back();
                return v;
            }
        }
        pos = end + 2;
    }
    return "";
}

static bool is_hex64(const std::string &v) {
    if (v.size()!=64) return false;
    for (unsigned char c: v) if (!std::isxdigit(c)) return false;
    return true;
}
static bool secure_equal(const std::string &a,const std::string &b) {
    if (a.size()!=b.size()) return false;
    unsigned char d=0; for(size_t i=0;i<a.size();++i) d |= (unsigned char)(a[i]^b[i]); return d==0;
}
static std::string secret_path() {
    char appdata[MAX_PATH]{}; DWORD n=GetEnvironmentVariableA("APPDATA",appdata,MAX_PATH);
    std::string base=(n>0&&n<MAX_PATH)?std::string(appdata):".";
    std::string d1=base+"\\obs-studio\\plugin_config"; CreateDirectoryA(d1.c_str(),nullptr);
    std::string d2=d1+"\\maskyma-obs"; CreateDirectoryA(d2.c_str(),nullptr);
    return d2+"\\secret.txt";
}
static std::string generate_secret() {
    unsigned char bytes[32]{};
    if (BCryptGenRandom(nullptr,bytes,sizeof(bytes),BCRYPT_USE_SYSTEM_PREFERRED_RNG)!=0) return "";
    std::ostringstream o; o<<std::hex<<std::setfill('0'); for(unsigned char b:bytes)o<<std::setw(2)<<(int)b; return o.str();
}
static void load_or_create_secret() {
    const auto path=secret_path(); std::ifstream in(path,std::ios::binary); std::string v;
    if(in){std::getline(in,v); if(is_hex64(v)){bridge_secret=v;return;}}
    bridge_secret=generate_secret(); if(!is_hex64(bridge_secret)) return;
    std::ofstream out(path,std::ios::binary|std::ios::trunc); out<<bridge_secret;
}
static bool authorized(const std::string &req) {
    const std::string h=header_value(req,"Authorization"); const std::string prefix="Bearer ";
    if(h.rfind(prefix,0)!=0 || !is_hex64(bridge_secret)) return false;
    return secure_equal(h.substr(prefix.size()),bridge_secret);
}

static bool valid_origin(const std::string &origin) {
    return origin.rfind("https://",0)==0 || origin.rfind("http://",0)==0;
}
static bool origin_allowed_or_claim(const std::string &origin, bool claim) {
    if (!valid_origin(origin)) return false;
    std::lock_guard<std::mutex> g(origin_mutex);
    if (trusted_origin.empty() && claim) trusted_origin = origin;
    return !trusted_origin.empty() && trusted_origin == origin;
}
static std::string response(int code, const char *type, const std::string &body, const std::string &origin="", bool keep=false) {
    std::ostringstream o;
    const char *reason = code==200?" OK":code==204?" No Content":code==400?" Bad Request":code==403?" Forbidden":code==413?" Payload Too Large":" Not Found";
    o << "HTTP/1.1 " << code << reason << "\r\nContent-Type: " << type << "\r\n";
    if (!origin.empty() && valid_origin(origin)) {
        std::lock_guard<std::mutex> g(origin_mutex);
        if (trusted_origin.empty() || trusted_origin == origin) o << "Access-Control-Allow-Origin: " << origin << "\r\nVary: Origin\r\n";
    }
    o << "Access-Control-Allow-Headers: Content-Type,Authorization,X-Maskyma-OBS\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n";
    if (!keep) o << "Content-Length: " << body.size() << "\r\nConnection: close\r\n";
    o << "\r\n" << body;
    return o.str();
}
static void send_all(SOCKET s,const std::string &v){ size_t p=0; while(running && p<v.size()){int n=send(s,v.data()+p,(int)(v.size()-p),0); if(n<=0)break;p+=n;} }

static void client(SOCKET c) {
    DWORD timeout=5000; setsockopt(c,SOL_SOCKET,SO_RCVTIMEO,(const char*)&timeout,sizeof(timeout)); setsockopt(c,SOL_SOCKET,SO_SNDTIMEO,(const char*)&timeout,sizeof(timeout));
    std::string req; char buf[8192]; int n;
    while (running && (n=recv(c,buf,sizeof(buf),0))>0){ req.append(buf,n); if(req.size()>MAX_REQUEST_BYTES){send_all(c,response(413,"application/json",R"({"ok":false,"error":"request too large"})"));return;} if(req.find("\r\n\r\n")!=std::string::npos)break; }
    auto eol=req.find("\r\n"); if(eol==std::string::npos){return;}
    std::istringstream first(req.substr(0,eol)); std::string method,path,ver; first>>method>>path>>ver;
    if (ver != "HTTP/1.1" && ver != "HTTP/1.0") { send_all(c,response(400,"application/json",R"({"ok":false})"));  return; }
    std::string origin=header_value(req,"Origin");
    std::string marker=header_value(req,"X-Maskyma-OBS");
    size_t content_len=0; std::string cl=header_value(req,"Content-Length");
    if(!cl.empty()) { try { size_t used=0; unsigned long long v=std::stoull(cl,&used); if(used!=cl.size() || v>MAX_REQUEST_BYTES) throw std::out_of_range("len"); content_len=(size_t)v; } catch(...) { send_all(c,response(413,"application/json",R"({"ok":false,"error":"invalid length"})"));  return; } }
    auto hdr=req.find("\r\n\r\n"); std::string body=hdr==std::string::npos?"":req.substr(hdr+4);
    while(running && body.size()<content_len && (n=recv(c,buf,sizeof(buf),0))>0) { body.append(buf,n); if(body.size()>MAX_REQUEST_BYTES){send_all(c,response(413,"application/json",R"({"ok":false,"error":"request too large"})"));return;} }
    if(body.size()<content_len){send_all(c,response(400,"application/json",R"({"ok":false,"error":"short body"})"));return;}

    if(method=="OPTIONS"){
        if(!valid_origin(origin)){send_all(c,response(403,"text/plain","Forbidden"));return;}
        send_all(c,response(204,"text/plain","",origin));return;
    }
    if(method=="POST" && path=="/foundry/state"){
        // Authenticate before allowing an origin to become trusted. This prevents
        // an unauthenticated preflight/request from pinning the bridge to a hostile origin.
        if(marker!="1" || !valid_origin(origin) || !authorized(req) || !origin_allowed_or_claim(origin,true)){send_all(c,response(403,"application/json",R"({"ok":false,"error":"unauthorized"})",origin));return;}
        if(body.find("\"users\"")==std::string::npos || body.find("\"settings\"")==std::string::npos){send_all(c,response(400,"application/json",R"({"ok":false})",origin));return;}
        {std::lock_guard<std::mutex> g(state_mutex); snapshot=body.substr(0,MAX_REQUEST_BYTES); ++state_revision;} state_cv.notify_all();
        foundry_seen = true;
        send_all(c,response(200,"application/json",R"({"ok":true})",origin));  return;
    }
    if(path=="/api/state"){std::string st;{std::lock_guard<std::mutex>g(state_mutex);st=snapshot;}send_all(c,response(200,"application/json",st));return;}
    if(path=="/status"){
        std::string st = std::string(R"({"ok":true,"service":"Maskyma OBS Plugin","port":17891,"foundryConnected":)") + (foundry_seen.load()?"true":"false") + "}";
        send_all(c,response(200,"application/json",st));return;
    }
    if(path=="/overlay"||path=="/overlay/players"||path=="/overlay/gm"||path=="/overlay/speaker"){send_all(c,response(200,"text/html; charset=utf-8",overlay_html));return;}
    if(path=="/events"){
        std::string h="HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-cache\r\nConnection: keep-alive\r\nX-Content-Type-Options: nosniff\r\n\r\n";
        send_all(c,h); uint64_t seen=UINT64_MAX;
        while(running){ std::string st; uint64_t rev; {std::unique_lock<std::mutex>g(state_mutex); state_cv.wait_for(g,std::chrono::seconds(15),[&]{return !running || state_revision!=seen;}); if(!running)break; st=snapshot; rev=state_revision;} if(rev!=seen){ std::string event="data: "+st+"\n\n"; if(send(c,event.c_str(),(int)event.size(),0)<=0)break; seen=rev; } else { const char *ping=": ping\n\n"; if(send(c,ping,8,0)<=0)break; } }
         return;
    }
    send_all(c,response(404,"text/plain","Maskyma OBS Plugin"));
}

// Only the server thread owns the list and the listening socket. A worker
// closes its own socket under the same lock used to interrupt a pending read.
struct ClientTask {
    std::mutex mutex;
    SOCKET socket;
    std::thread worker;

    explicit ClientTask(SOCKET accepted) : socket(accepted), worker([this, accepted] {
        try { client(accepted); }
        catch (...) { blog(LOG_WARNING, "[Maskyma] Client request failed"); }
        std::lock_guard<std::mutex> guard(mutex);
        closesocket(accepted);
        socket = INVALID_SOCKET;
    }) {}

    bool finished() {
        std::lock_guard<std::mutex> guard(mutex);
        return socket == INVALID_SOCKET;
    }

    void interrupt() {
        std::lock_guard<std::mutex> guard(mutex);
        if (socket != INVALID_SOCKET) shutdown(socket, SD_BOTH);
    }

    ~ClientTask() { worker.join(); }
};

static void server() {
    WSADATA w; if(WSAStartup(MAKEWORD(2,2),&w)!=0)return;
    SOCKET listen_socket=socket(AF_INET,SOCK_STREAM,IPPROTO_TCP); if(listen_socket==INVALID_SOCKET){WSACleanup();return;}
    sockaddr_in a{}; a.sin_family=AF_INET; a.sin_port=htons(PORT); inet_pton(AF_INET,"127.0.0.1",&a.sin_addr);
    int yes=1; setsockopt(listen_socket,SOL_SOCKET,SO_REUSEADDR,(char*)&yes,sizeof(yes));
    if(bind(listen_socket,(sockaddr*)&a,sizeof(a))==SOCKET_ERROR || listen(listen_socket,SOMAXCONN)==SOCKET_ERROR){closesocket(listen_socket);listen_socket=INVALID_SOCKET;WSACleanup();return;}
    blog(LOG_INFO,"[Maskyma] Native OBS bridge active on 127.0.0.1:%d",PORT);
    std::list<ClientTask> clients;
    while (running) {
        clients.remove_if([](ClientTask &task) { return task.finished(); });
        fd_set readable;
        FD_ZERO(&readable);
        FD_SET(listen_socket, &readable);
        timeval timeout{0, 200000};
        const int ready = select(0, &readable, nullptr, nullptr, &timeout);
        if (ready == SOCKET_ERROR || !running) break;
        if (!ready) continue;
        SOCKET c = accept(listen_socket, nullptr, nullptr);
        if (c == INVALID_SOCKET) break;
        try { clients.emplace_back(c); }
        catch (...) { closesocket(c); }
    }
    closesocket(listen_socket);
    running = false;
    state_cv.notify_all();
    for (auto &task : clients) task.interrupt();
    clients.clear();
    WSACleanup();
}

static void stop_server() {
    running = false;
    state_cv.notify_all();
    if (server_thread.joinable()) server_thread.join();
}

static void copy_text_to_clipboard(HWND owner, const std::string &text) {
    if (!OpenClipboard(owner)) return;
    EmptyClipboard();
    HGLOBAL mem = GlobalAlloc(GMEM_MOVEABLE, text.size()+1);
    if (mem) {
        void *p = GlobalLock(mem);
        if (p) { memcpy(p,text.c_str(),text.size()+1); GlobalUnlock(mem); SetClipboardData(CF_TEXT,mem); mem=nullptr; }
        if (mem) GlobalFree(mem);
    }
    CloseClipboard();
}

static void set_gui_font(HWND h) {
    SendMessageA(h,WM_SETFONT,(WPARAM)GetStockObject(DEFAULT_GUI_FONT),TRUE);
}

static HWND add_static(HWND parent,const char *text,int x,int y,int w,int h) {
    HWND c=CreateWindowExA(0,"STATIC",text,WS_CHILD|WS_VISIBLE,x,y,w,h,parent,nullptr,GetModuleHandleA(nullptr),nullptr); set_gui_font(c); return c;
}
static HWND add_edit(HWND parent,const char *text,int id,int x,int y,int w,int h) {
    HWND c=CreateWindowExA(WS_EX_CLIENTEDGE,"EDIT",text,WS_CHILD|WS_VISIBLE|ES_READONLY|ES_AUTOHSCROLL,x,y,w,h,parent,(HMENU)(INT_PTR)id,GetModuleHandleA(nullptr),nullptr); set_gui_font(c); return c;
}
static HWND add_button(HWND parent,const char *text,int id,int x,int y,int w,int h) {
    HWND c=CreateWindowExA(0,"BUTTON",text,WS_CHILD|WS_VISIBLE|BS_PUSHBUTTON,x,y,w,h,parent,(HMENU)(INT_PTR)id,GetModuleHandleA(nullptr),nullptr); set_gui_font(c); return c;
}

static constexpr int ID_COPY_SECRET=2001;
static constexpr int ID_COPY_ALL=2002;
static constexpr int ID_COPY_PLAYERS=2003;
static constexpr int ID_COPY_GM=2004;
static constexpr int ID_COPY_SPEAKER=2005;

static LRESULT CALLBACK config_wndproc(HWND hwnd,UINT msg,WPARAM wp,LPARAM lp) {
    switch(msg) {
        case WM_CREATE: {
            HFONT titleFont=CreateFontA(22,0,0,0,FW_BOLD,FALSE,FALSE,FALSE,DEFAULT_CHARSET,OUT_DEFAULT_PRECIS,CLIP_DEFAULT_PRECIS,DEFAULT_QUALITY,DEFAULT_PITCH|FF_DONTCARE,"Segoe UI");
            HWND title=add_static(hwnd,"Maskyma OBS Plugin",18,14,430,30); SendMessageA(title,WM_SETFONT,(WPARAM)titleFont,TRUE);
            add_static(hwnd,"Version 1.1.3",18,45,160,20);
            add_static(hwnd,"Bridge OBS :",18,78,100,20); add_static(hwnd,"Actif - 127.0.0.1:17891",120,78,300,20);
            add_static(hwnd,"Foundry :",18,103,100,20); foundry_status_hwnd=add_static(hwnd,foundry_seen.load()?"Connecte - etat recu":"En attente de connexion",120,103,300,20);

            add_static(hwnd,"Cle de securite",18,140,180,20);
            add_edit(hwnd,bridge_secret.c_str(),2101,18,162,430,24); add_button(hwnd,"Copier",ID_COPY_SECRET,458,161,80,26);
            add_static(hwnd,"A coller dans Foundry VTT > Maskyma > OBS",18,190,420,20);

            add_static(hwnd,"URL des overlays OBS",18,225,220,20);
            add_edit(hwnd,"http://127.0.0.1:17891/overlay",2102,18,248,430,24); add_button(hwnd,"Copier",ID_COPY_ALL,458,247,80,26);
            add_edit(hwnd,"http://127.0.0.1:17891/overlay/players",2103,18,280,430,24); add_button(hwnd,"Copier",ID_COPY_PLAYERS,458,279,80,26);
            add_edit(hwnd,"http://127.0.0.1:17891/overlay/gm",2104,18,312,430,24); add_button(hwnd,"Copier",ID_COPY_GM,458,311,80,26);
            add_edit(hwnd,"http://127.0.0.1:17891/overlay/speaker",2105,18,344,430,24); add_button(hwnd,"Copier",ID_COPY_SPEAKER,458,343,80,26);
            add_static(hwnd,"Ces URL peuvent etre utilisees dans une Source navigateur OBS.",18,380,500,20);
            SetTimer(hwnd,1,750,nullptr);
            return 0;
        }
        case WM_TIMER:
            if(foundry_status_hwnd) SetWindowTextA(foundry_status_hwnd,foundry_seen.load()?"Connecte - etat recu":"En attente de connexion");
            return 0;
        case WM_COMMAND: {
            const int id=LOWORD(wp);
            if(id==ID_COPY_SECRET) copy_text_to_clipboard(hwnd,bridge_secret);
            else if(id==ID_COPY_ALL) copy_text_to_clipboard(hwnd,"http://127.0.0.1:17891/overlay");
            else if(id==ID_COPY_PLAYERS) copy_text_to_clipboard(hwnd,"http://127.0.0.1:17891/overlay/players");
            else if(id==ID_COPY_GM) copy_text_to_clipboard(hwnd,"http://127.0.0.1:17891/overlay/gm");
            else if(id==ID_COPY_SPEAKER) copy_text_to_clipboard(hwnd,"http://127.0.0.1:17891/overlay/speaker");
            return 0;
        }
        case WM_CLOSE: DestroyWindow(hwnd); return 0;
        case WM_DESTROY:
            KillTimer(hwnd,1); config_hwnd=nullptr; foundry_status_hwnd=nullptr; return 0;
    }
    return DefWindowProcA(hwnd,msg,wp,lp);
}

static void show_config_window() {
    if(config_hwnd && IsWindow(config_hwnd)) { ShowWindow(config_hwnd,SW_RESTORE); SetForegroundWindow(config_hwnd); return; }
    static bool registered=false;
    if(!registered) {
        WNDCLASSEXA wc{}; wc.cbSize=sizeof(wc); wc.lpfnWndProc=config_wndproc; wc.hInstance=GetModuleHandleA(nullptr); wc.hCursor=LoadCursor(nullptr,IDC_ARROW); wc.hbrBackground=(HBRUSH)(COLOR_WINDOW+1); wc.lpszClassName="MaskymaObsConfigWindow";
        if(!RegisterClassExA(&wc) && GetLastError()!=ERROR_CLASS_ALREADY_EXISTS) return;
        registered=true;
    }
    config_hwnd=CreateWindowExA(WS_EX_DLGMODALFRAME,"MaskymaObsConfigWindow","Maskyma",WS_OVERLAPPED|WS_CAPTION|WS_SYSMENU|WS_MINIMIZEBOX,CW_USEDEFAULT,CW_USEDEFAULT,575,455,nullptr,nullptr,GetModuleHandleA(nullptr),nullptr);
    if(config_hwnd){ShowWindow(config_hwnd,SW_SHOW);UpdateWindow(config_hwnd);}
}

static void tools_cb(void*){show_config_window();}

bool obs_module_load(void){
    load_or_create_secret(); if(!is_hex64(bridge_secret)){blog(LOG_ERROR,"[Maskyma] Could not initialize OBS bridge security key"); return false;}
    foundry_seen=false;
    running=true; server_thread=std::thread(server);
    obs_frontend_add_tools_menu_item("Maskyma",tools_cb,nullptr);
    blog(LOG_INFO,"[Maskyma] OBS plugin v1.1.3 loaded");
    return true;
}
void obs_module_unload(void){if(config_hwnd && IsWindow(config_hwnd)) DestroyWindow(config_hwnd);stop_server();blog(LOG_INFO,"[Maskyma] OBS plugin unloaded");}
