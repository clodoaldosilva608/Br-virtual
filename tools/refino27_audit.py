#!/usr/bin/env python3
import json,subprocess,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
ENTRY=r"""
const r=await import(process.argv[2]+"/src/refino27.ts");
console.log(JSON.stringify({p:r.PRIVACY27,red:r.redact27("a@b.com 123.456.789-00 81 99999-8888"),rep:r.createLocalReport27("seguranca","ponto 1",10,"mail a@b.com"),no:r.canActivate27({accepted:false,isPublicOffice:true}),yes:r.canActivate27({accepted:true,isPublicOffice:true,officialAuthorization:true,contentReviewed:true}),list:r.safetyChecklist27()}));
"""
with tempfile.TemporaryDirectory() as td:
 e=Path(td)/"e.ts"; b=Path(td)/"b.mjs"; e.write_text(ENTRY)
 subprocess.run([str(ROOT/"node_modules/.bin/esbuild"),str(e),"--bundle","--platform=node","--format=esm",f"--outfile={b}"],check=True,capture_output=True,text=True)
 out=subprocess.run(["node",str(b),str(ROOT)],check=True,capture_output=True,text=True).stdout
from types import SimpleNamespace
def ns(x):
 return SimpleNamespace(**{k:ns(v) for k,v in x.items()}) if isinstance(x,dict) else [ns(v) for v in x] if isinstance(x,list) else x
m=ns(json.loads(out)); fails=[]; checks=0
def check(c,msg):
 global checks; checks+=1; print(("OK  " if c else "FAIL"),msg)
 if not c: fails.append(msg)

check(m.p.account=="nenhuma" and not m.p.network and not m.p.storage and not m.p.personalData,"sem conta/rede/storage/dado pessoal")
check("a@b.com" not in m.red and "123" not in m.red and "99999" not in m.red,"redação email/documento/telefone")
check(m.rep.status=="registrado-local" and not m.rep.personalData,"denúncia local efêmera")
check(not m.no.allowed and len(m.no.missing)==3,"repartição sem aceite/autorização/conteúdo bloqueada")
check(m.yes.allowed and not m.yes.missing,"ativação só com todas as travas")
check(len(m.list)>=5,"checklist de segurança")

print(f"\n{checks} checagens, {len(fails)} falhas")
sys.exit(1 if fails else 0)
