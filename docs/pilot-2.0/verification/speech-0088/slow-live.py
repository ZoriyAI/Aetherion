"""Delay only the first request to the configured local model. Never generate or modify an answer."""
import os,sys,threading,time,subprocess,socketserver,http.client
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
class Delay(BaseHTTPRequestHandler):
    count=0
    def log_message(self,*args): pass
    def do_POST(self):
        body=self.rfile.read(int(self.headers['Content-Length']))
        Delay.count+=1
        if Delay.count==1:
            print("DELAY_FIRST_REQUEST_SECONDS 62",flush=True)
            time.sleep(62)
        headers={k:v for k,v in self.headers.items() if k.lower() not in ['host','connection','content-length']}
        req=http.client.HTTPConnection("127.0.0.1",11434,timeout=180)
        try:
            req.request("POST",self.path,body=body,headers=headers)
            res=req.getresponse()
            answer=res.read()
            print("REAL_MODEL_RESULT",Delay.count,res.status,flush=True)
            self.send_response(res.status)
            self.send_header("Content-Type",res.getheader("Content-Type","application/json"))
            self.send_header("Content-Length",str(len(answer)))
            self.end_headers()
            self.wfile.write(answer)
        finally: req.close()
with HTTPServer(("127.0.0.1",0),Delay) as httpd:
    threading.Thread(target=httpd.serve_forever,daemon=True).start()
    env=dict(os.environ,AETHERION_AI_PORT=str(httpd.server_port),AETHERION_AI_MODEL="qwen3:4b-instruct")
    env.pop('AETHERION_AI_KEY_FILE',None)
    raise SystemExit(subprocess.call([sys.executable,'-B','pilot-v2/verification/campaign-personal-choice.py',
     sys.argv[1],sys.argv[2],'--live','--seed','tool='+sys.argv[3],'--variant','refusal-leave'],env=env))
