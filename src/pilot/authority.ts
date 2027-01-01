import { Rooms, RoomError, type RoomSnapshot } from '../connected/rooms'

export interface Service {
  url:string
  publicKey:string
  secret:string
  origin:string
}

interface Gate {
  ok:boolean
  error?:'denied'|'conflict'|'closed'|'capacity'|'rate'
  version:number
  state:RoomSnapshot|null
  admit:boolean
  now_ms:number
}

const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
const invalid=()=>new RoomError(401,'Sign in again to resume your seat.')

async function identity(config:Service,token:string) {
  if(!/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(token)||token.length>8192)throw invalid()
  // GoTrue is the verifier. Never trust the browser's JWT claims in isolation.
  const result=await fetch(config.url+'/auth/v1/user',{
    headers:{apikey:config.publicKey,Authorization:token},redirect:'error',signal:AbortSignal.timeout(4500)
  })
  if(result.status>=500||result.status===429)throw Error('Auth unavailable')
  if(!result.ok)throw invalid()
  const user=await result.json()
  let claims
  try{claims=JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')))}
  catch{throw invalid()}
  if(typeof user?.id!=='string'||!uuid.test(user.id)||user.id!==claims?.sub||
    typeof claims?.session_id!=='string'||!uuid.test(claims.session_id)||
    claims.role!=='authenticated'||!Number.isSafeInteger(claims.exp)||claims.exp*1000<=Date.now()||
    user.is_anonymous!==false||!user.email_confirmed_at)throw invalid()
  return {p_user:user.id as string,p_session:claims.session_id as string}
}

async function bodyOf(req:Request) {
  if(req.headers.get('content-type')?.split(';')[0].trim()!=='application/json'||!req.body)
    throw new RoomError(400,'Expected JSON.')
  const reader=req.body.getReader()
  const bytes=new Uint8Array(1024)
  let expired=false
  const timeout=setTimeout(()=>{expired=true;void reader.cancel()},4500)
  let size=0
  try{
    for(;;){
      const {done,value}=await reader.read()
      if(expired)throw new RoomError(408,'Read timed out.')
      if(done)break
      if(value.length>bytes.length-size){
        void reader.cancel()
        throw new RoomError(413,'Command too large.')
      }
      bytes.set(value,size)
      size+=value.length
    }
  }finally{clearTimeout(timeout)}
  try{return JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(bytes.subarray(0,size)))}
  catch{throw new RoomError(400,'Invalid JSON.')}
}

function failure(error:Gate['error']):never {
  switch(error){
    case 'denied':throw new RoomError(403,'This account or session has no pilot access.')
    case 'capacity':throw new RoomError(503,'Pilot limit reached. Offline play is available.')
    case 'closed':throw new RoomError(503,'New rooms are closed. You can still play offline.')
    case 'rate':throw new RoomError(429,'Request limit reached. Wait one minute before reconnecting.')
    case 'conflict':throw new RoomError(409,'The position changed. Refresh your view.')
    default:throw Error('Database unavailable')
  }
}

export function authority(config:Service) {
  async function rpc(name:'open'|'commit',body:object):Promise<Gate>{
    const key=config.secret
    const response=await fetch(config.url+'/rest/v1/rpc/command_'+name,{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(4500),
      headers:{'Content-Type':'application/json',apikey:key,
        ...(key.startsWith('sb_secret_')?{}:{Authorization:'Bearer '+key})},
      body:JSON.stringify(body)
    })
    if(!response.ok)throw Error('Store unavailable')
    return response.json()
  }
  return async(req:Request):Promise<Response>=>{
    const headers={
      'Cache-Control':'private, no-store','Content-Type':'application/json','Vary':'Origin',
      'Access-Control-Allow-Origin':config.origin,'Access-Control-Allow-Methods':'POST, OPTIONS',
      'Access-Control-Allow-Headers':'content-type, authorization, apikey'
    }
    const reply=(status:number,data?:string)=>new Response(data??null,{status,headers})
    try{
      if(req.headers.get('origin')!==config.origin)return reply(403)
      if(req.method==='OPTIONS')return reply(204)
      if(req.method!=='POST')return reply(405)
      const command=await bodyOf(req)
      const read=command?.type==='read'
      if(read&&(Object.keys(command).some(k=>k!=='type'&&k!=='since')||
        ('since' in command&&(typeof command.since!=='string'||command.since.length>128))))
        throw new RoomError(400,'Invalid read.')
      const who=await identity(config,req.headers.get('authorization')??'')
      for(let attempt=0;attempt<3;attempt++){
        const opened=await rpc('open',who)
        if(opened?.ok!==true)failure(opened?.error)
        if(typeof opened.admit!=='boolean'||!Number.isSafeInteger(opened.now_ms)||opened.now_ms<0||
          !Number.isSafeInteger(opened.version)||opened.version<0||
          (opened.state===null&&opened.version!==0))throw Error('Invalid checkpoint')
        const options={now:()=>opened.now_ms,slots:2,allowance:4}
        const rooms=opened.state===null?new Rooms(options):Rooms.restore(opened.state,options)
        const token=rooms.identify(who.p_user)
        const result=read?rooms.read(token):rooms.send(token,command)
        // Unchanged short polls do not rewrite the checkpoint. The client
        // requests a full view periodically to renew its presence.
        if(read&&command.since===result.stamp)return reply(204)
        const payload=JSON.stringify(result)
        if(new TextEncoder().encode(payload).length>32768)failure('capacity')
        const snapshot=rooms.exportState()
        const p_new=snapshot.state.admitted>(opened.state?.state.admitted??0)
        if(p_new&&!opened.admit)failure('closed')
        const written=await rpc('commit',{...who,p_version:opened.version,p_new,p_state:snapshot})
        if(written?.ok===true)return reply(200,payload)
        if(written?.error!=='conflict')failure(written?.error)
      }
      failure('conflict')
    }catch(error){
      if(error instanceof RoomError)return reply(error.status,JSON.stringify({error:error.message}))
      return reply(503,JSON.stringify({error:'Pilot unavailable. Local play is still available.'}))
    }
  }
}
