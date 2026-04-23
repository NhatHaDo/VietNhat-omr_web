import { useState, useCallback, useRef } from "react";

const API = "http://localhost:8000";

const SECTIONS = {
  "Toán (Bắt buộc)": Array.from({length:15},(_,i)=>`toan${String(i+1).padStart(2,"0")}`),
  "PTBV (Bắt buộc)": Array.from({length:5}, (_,i)=>`ptbv${String(i+1).padStart(2,"0")}`),
  "Vật lý":          Array.from({length:10},(_,i)=>`vl${String(i+1).padStart(2,"0")}`),
  "Hóa học":         Array.from({length:10},(_,i)=>`hh${String(i+1).padStart(2,"0")}`),
  "Sinh học":        Array.from({length:10},(_,i)=>`sh${String(i+1).padStart(2,"0")}`),
  "CNNN":            Array.from({length:10},(_,i)=>`cnnn${String(i+1).padStart(2,"0")}`),
};
const ALL_Q = Object.values(SECTIONS).flat();

// Normalize key: bỏ leading zeros để khớp với CSV (toan01 -> toan1)
const normKey = k => k.replace(/(\d+)$/, (_, n) => String(parseInt(n)));

const makeEmpty = () => Object.fromEntries(ALL_Q.map(q=>[q,""]));

function classify(student, correct) {
  if (!student) return "empty";
  if (student.length > 1) return "invalid";
  if (student === correct) return "correct";
  return "wrong";
}

// ── Modal chi tiết ───────────────────────────────────────────────────────────
function DetailModal({ row, answers, onClose }) {
  const allQs = Object.entries(SECTIONS).flatMap(([sec, qs]) =>
    qs.map((q, i) => {
      const nk      = normKey(q);                          // toan1, vl2, ...
      const student = (row[nk] || "").trim().toUpperCase();
      const correct = (answers[nk] || "").toUpperCase();
      return { sec, q, nk, i: i+1, student, correct, status: classify(student, correct) };
    })
  );
  const counts = allQs.reduce((a,q) => ({...a, [q.status]:(a[q.status]||0)+1}), {});

  // SBD: ghép sbd1..4
  const sbd  = [1,2,3,4].map(j=>row[`sbd${j}`]||"").join("");
  // Mã đề: ghép made1..3
  const made = [1,2,3].map(j=>row[`made${j}`]||"").join("");
  // Ca thi: chỉ lấy cathi1 (có thể là chuỗi dài do OMR đọc cả cột)
  const cathi = row["cathi1"] || "—";

  return (
    <div style={S.overlay} onClick={onClose}>
      <div style={S.modal} onClick={e=>e.stopPropagation()}>

        {/* Header */}
        <div style={S.mHead}>
          <div>
            <div style={{fontWeight:700, fontSize:15}}>📋 {row.file_id}</div>
            <div style={{fontSize:12, opacity:.85, marginTop:2}}>
              SBD: <b>{sbd}</b> &nbsp;|&nbsp; Mã đề: <b>{made}</b> &nbsp;|&nbsp; Ca thi: <b>{cathi}</b>
            </div>
          </div>
          <button style={S.closeBtn} onClick={onClose}>✕</button>
        </div>

        <div style={S.mBody}>
          {/* Summary bar */}
          <div style={S.summRow}>
            {[
              ["✅ Đúng",         counts.correct||0,   "#c6efce","#276221"],
              ["❌ Sai",          counts.wrong||0,     "#ffc7ce","#9c0006"],
              ["— Bỏ trống",     counts.empty||0,     "#ffeb9c","#7d6608"],
              ["⚠️ Không hợp lệ",counts.invalid||0,   "#f4ccff","#6a0dad"],
              ["🏆 Tổng điểm",   parseFloat(row.TOTAL||0),"#dbeafe","#1e40af"],
            ].map(([label,val,bg,color])=>(
              <div key={label} style={{...S.sumCard, background:bg, color}}>
                <div style={{fontSize:22, fontWeight:700}}>{val}</div>
                <div style={{fontSize:11, marginTop:2}}>{label}</div>
              </div>
            ))}
          </div>

          <div style={S.mCols}>
            {/* Trái: bảng câu */}
            <div style={{flex:"0 0 420px", minWidth:0}}>
              <h4 style={S.mSubTitle}>Chi tiết từng câu</h4>
              {Object.entries(SECTIONS).map(([sec, qs])=>{
                const secQs = allQs.filter(q=>q.sec===sec);
                return (
                  <div key={sec} style={{marginBottom:14}}>
                    <div style={{fontSize:12, fontWeight:700, color:"#555", marginBottom:6}}>{sec}</div>
                    <div style={{display:"flex", flexWrap:"wrap", gap:5}}>
                      {secQs.map(({q,i,student,correct,status})=>{
                        const c={
                          correct:{bg:"#c6efce",bd:"#4caf50",tx:"#276221"},
                          wrong:  {bg:"#ffc7ce",bd:"#f44336",tx:"#9c0006"},
                          empty:  {bg:"#f5f5f5",bd:"#ccc",   tx:"#999"  },
                          invalid:{bg:"#f4ccff",bd:"#9c27b0",tx:"#6a0dad"},
                        }[status];
                        return (
                          <div key={q} style={{
                            width:46, padding:"5px 3px", borderRadius:7,
                            background:c.bg, border:`1px solid ${c.bd}`,
                            textAlign:"center"
                          }}>
                            <div style={{fontSize:10, color:"#666"}}>C{i}</div>
                            <div style={{fontSize:14, fontWeight:700, color:c.tx}}>
                              {student||"—"}
                            </div>
                            {status!=="correct" && correct && (
                              <div style={{fontSize:9, color:"#555", lineHeight:1}}>({correct})</div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {/* Legend */}
              <div style={{marginTop:12, padding:10, background:"#f9f9f9", borderRadius:6}}>
                <div style={{fontSize:11, fontWeight:700, marginBottom:6, color:"#555"}}>Chú thích:</div>
                {[
                  ["#c6efce","#4caf50","Đúng"],
                  ["#ffc7ce","#f44336","Sai — đáp án đúng hiển thị trong ngoặc"],
                  ["#f5f5f5","#ccc",   "Bỏ trống"],
                  ["#f4ccff","#9c27b0","Tô nhiều ô (không hợp lệ)"],
                ].map(([bg,bd,lb])=>(
                  <div key={lb} style={{display:"flex",alignItems:"center",gap:6,fontSize:11,marginBottom:3}}>
                    <div style={{width:14,height:14,background:bg,border:`1px solid ${bd}`,borderRadius:3,flexShrink:0}}/>
                    {lb}
                  </div>
                ))}
              </div>
            </div>

            {/* Phải: ảnh */}
            <div style={{flex:1, minWidth:260}}>
              <h4 style={S.mSubTitle}>Phiếu đã nhận dạng</h4>
              {row.checked_image
                ? <img src={`data:image/jpeg;base64,${row.checked_image}`}
                    alt="Phiếu đã chấm"
                    style={{width:"100%", borderRadius:8, border:"1px solid #ddd", boxShadow:"0 2px 8px #0002"}}/>
                : <div style={{textAlign:"center",padding:40,color:"#aaa",background:"#f9f9f9",borderRadius:8}}>
                    <div style={{fontSize:32}}>🖼️</div>
                    <p style={{margin:"8px 0 0"}}>Không tìm thấy ảnh đã xử lý</p>
                  </div>
              }
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── App chính ────────────────────────────────────────────────────────────────
export default function App() {
  const [images,    setImages]    = useState([]);
  const [answers,   setAnswers]   = useState(makeEmpty());
  const [scoring,   setScoring]   = useState({correct:1.0,wrong:-0.25,unanswered:0.0});
  const [loading,   setLoading]   = useState(false);
  const [result,    setResult]    = useState(null);
  const [error,     setError]     = useState("");
  const [tab,       setTab]       = useState("upload");
  const [detailRow, setDetailRow] = useState(null);
  const importRef = useRef();

  const onDrop = useCallback(e=>{
    e.preventDefault();
    const files = Array.from(e.dataTransfer?.files||e.target.files||[]);
    setImages(p=>[...p,...files.filter(f=>f.type.startsWith("image/"))]);
  },[]);

  const setAns = (q,v) => setAnswers(p=>({...p,[q]:v.toUpperCase()}));

  const exportJSON = () => {
    const a = Object.assign(document.createElement("a"),{
      href: URL.createObjectURL(new Blob([JSON.stringify({scoring,answers},null,2)],{type:"application/json"})),
      download:"answer_key.json"
    });
    a.click();
  };

  const importJSON = e => {
    const file=e.target.files[0]; if(!file) return;
    const r=new FileReader();
    r.onload=ev=>{
      try{
        const d=JSON.parse(ev.target.result);
        if(d.answers) setAnswers(p=>({...p,...d.answers}));
        if(d.scoring) setScoring(d.scoring);
      }catch{ setError("File JSON không hợp lệ!"); }
    };
    r.readAsText(file); e.target.value="";
  };

  const filledCount = Object.values(answers).filter(v=>v!=="").length;

  const submit = async () => {
    if(!images.length)    {setError("Chưa chọn ảnh!");    return;}
    if(!filledCount)      {setError("Chưa nhập đáp án!"); return;}
    setError(""); setLoading(true); setResult(null);
    try{
      const fd=new FormData();
      images.forEach(img=>fd.append("images",img));
      fd.append("answer_key",JSON.stringify({scoring,answers}));
      const res=await fetch(`${API}/grade`,{method:"POST",body:fd});
      const data=await res.json();
      if(!res.ok) throw new Error(data.detail||"Lỗi server");
      setResult(data); setTab("result");
    }catch(e){setError(e.message);}
    finally{setLoading(false);}
  };

  const stats = () => {
    if(!result) return {};
    const map={
      "Tổng":   r=>parseFloat(r.TOTAL||0),
      "Toán":   r=>parseFloat(r["Toan (Bat buoc)_score"]||0),
      "PTBV":   r=>parseFloat(r["PTBV (Bat buoc)_score"]||0),
      "Vật lý": r=>parseFloat(r["Vat ly_score"]||0),
      "Hóa":    r=>parseFloat(r["Hoa hoc_score"]||0),
      "Sinh":   r=>parseFloat(r["Sinh hoc_score"]||0),
      "CNNN":   r=>parseFloat(r["CNNN_score"]||0),
    };
    return Object.fromEntries(Object.entries(map).map(([l,fn])=>{
      const v=result.rows.map(fn).filter(x=>!isNaN(x));
      return [l, v.length?(v.reduce((a,b)=>a+b,0)/v.length).toFixed(2):"—"];
    }));
  };

  return (
    <div style={S.app}>
      <header style={S.header}>
        <h1 style={S.title}>🎓 VJU OMR — Chấm Phiếu Trắc Nghiệm</h1>
        <p style={S.subtitle}>Trường Đại học Việt Nhật</p>
      </header>

      <div style={S.tabs}>
        {[["upload","📁 Upload Ảnh"],["key","✏️ Đáp Án"],["result","📊 Kết Quả"]].map(([id,lb])=>(
          <button key={id} style={{...S.tab,...(tab===id?S.tabActive:{})}} onClick={()=>setTab(id)}>
            {lb}
            {id==="upload"&&images.length>0&&<span style={S.badge}>{images.length}</span>}
            {id==="key"&&filledCount>0&&<span style={S.badge}>{filledCount}/{ALL_Q.length}</span>}
          </button>
        ))}
      </div>

      <div style={S.body}>
        {/* Upload */}
        {tab==="upload"&&(
          <div>
            <div style={S.dropzone} onDrop={onDrop} onDragOver={e=>e.preventDefault()}
              onClick={()=>document.getElementById("fi").click()}>
              <div style={{fontSize:48}}>📄</div>
              <p style={{margin:"8px 0 4px",fontWeight:600}}>Kéo thả ảnh phiếu thi vào đây</p>
              <p style={{margin:0,color:"#888",fontSize:13}}>hoặc click để chọn file (.jpg, .png)</p>
              <input id="fi" type="file" multiple accept="image/*" style={{display:"none"}} onChange={onDrop}/>
            </div>
            {images.length>0&&(
              <div style={S.fileList}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8}}>
                  <b>Đã chọn {images.length} ảnh</b>
                  <button style={S.btnDanger} onClick={()=>setImages([])}>Xóa tất cả</button>
                </div>
                {images.map((f,i)=>(
                  <div key={i} style={S.fileItem}>
                    <span>📷 {f.name}</span>
                    <button style={S.removeBtn} onClick={()=>setImages(p=>p.filter((_,j)=>j!==i))}>✕</button>
                  </div>
                ))}
              </div>
            )}
            <div style={S.actions}>
              <button style={S.btnSecondary} onClick={()=>setTab("key")}>Tiếp theo: Nhập đáp án →</button>
            </div>
          </div>
        )}

        {/* Đáp án */}
        {tab==="key"&&(
          <div>
            <div style={{display:"flex",gap:8,marginBottom:16,flexWrap:"wrap",alignItems:"center"}}>
              <span style={{fontWeight:600,fontSize:14}}>
                Đã nhập: <span style={{color:"#1f4e79"}}>{filledCount}/{ALL_Q.length}</span> câu
              </span>
              <div style={{marginLeft:"auto",display:"flex",gap:8,flexWrap:"wrap"}}>
                <button style={S.btnSmall} onClick={exportJSON}>⬇️ Xuất JSON</button>
                <button style={S.btnSmall} onClick={()=>importRef.current.click()}>⬆️ Import JSON</button>
                <input ref={importRef} type="file" accept=".json" style={{display:"none"}} onChange={importJSON}/>
                <button style={{...S.btnSmall,background:"#fff0f0",color:"#c00",borderColor:"#faa"}}
                  onClick={()=>setAnswers(makeEmpty())}>🗑 Xóa hết</button>
              </div>
            </div>

            {Object.entries(SECTIONS).map(([sec,qs])=>(
              <div key={sec} style={S.section}>
                <h3 style={S.secTitle}>{sec}</h3>
                <div style={S.ansGrid}>
                  {qs.map((q,i)=>(
                    <div key={q} style={S.ansItem}>
                      <label style={S.qLabel}>Câu {i+1}</label>
                      <select style={{...S.sel,
                        background:answers[q]?"#e8f4ff":"#fff",
                        borderColor:answers[q]?"#2e75b6":"#ccc",
                        fontWeight:answers[q]?"700":"400",
                        color:answers[q]?"#1f4e79":"#999",
                      }} value={answers[q]||""} onChange={e=>setAns(q,e.target.value)}>
                        <option value="">—</option>
                        {["A","B","C","D"].map(o=><option key={o} value={o}>{o}</option>)}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            ))}

            <div style={S.scoringBox}>
              <h3 style={{margin:"0 0 10px"}}>⚖️ Thang điểm</h3>
              <div style={S.ansGrid}>
                {[["correct","✅ Đúng"],["wrong","❌ Sai"],["unanswered","— Bỏ trống"]].map(([k,lb])=>(
                  <div key={k} style={S.ansItem}>
                    <label style={S.qLabel}>{lb}</label>
                    <input type="number" step="0.25" style={S.numIn}
                      value={scoring[k]}
                      onChange={e=>setScoring(p=>({...p,[k]:parseFloat(e.target.value)}))}/>
                  </div>
                ))}
              </div>
            </div>

            {error&&<div style={S.error}>⚠️ {error}</div>}
            <div style={S.actions}>
              <button style={S.btnPrimary} onClick={submit} disabled={loading}>
                {loading?"⏳ Đang chấm...":"🚀 Bắt đầu chấm điểm"}
              </button>
            </div>
          </div>
        )}

        {/* Kết quả */}
        {tab==="result"&&result&&(
          <div>
            <div style={S.statsRow}>
              {Object.entries(stats()).map(([lb,v])=>(
                <div key={lb} style={S.statCard}>
                  <div style={S.statLabel}>{lb}</div>
                  <div style={S.statVal}>{v}</div>
                  <div style={S.statSub}>TB / {result.count} TS</div>
                </div>
              ))}
            </div>
            <p style={{fontSize:12,color:"#888",margin:"0 0 8px"}}>👆 Click vào hàng để xem chi tiết phiếu</p>
            <div style={{overflowX:"auto"}}>
              <table style={S.table}>
                <thead><tr>
                  {["STT","File","SBD","Mã đề","Ca thi","Toán","PTBV","Vật lý","Hóa","Sinh","CNNN","TỔNG",""].map(h=>(
                    <th key={h} style={S.th}>{h}</th>
                  ))}
                </tr></thead>
                <tbody>
                  {result.rows.map((row,i)=>{
                    const sbd=  [1,2,3,4].map(j=>row[`sbd${j}`]||"").join("");
                    const made= [1,2,3].map(j=>row[`made${j}`]||"").join("");
                    const cathi= row["cathi1"]||"";
                    const total=parseFloat(row.TOTAL||0);
                    const tbg=  total>=15?"#c6efce":total>=8?"#ffeb9c":"#ffc7ce";
                    return (
                      <tr key={i} style={{...(i%2?S.trOdd:S.trEven),cursor:"pointer"}}
                        onClick={()=>setDetailRow(row)}>
                        <td style={S.td}>{i+1}</td>
                        <td style={{...S.td,fontSize:11}}>{row.file_id}</td>
                        <td style={S.td}>{sbd}</td>
                        <td style={S.td}>{made}</td>
                        <td style={S.td}>{cathi}</td>
                        {["Toan (Bat buoc)","PTBV (Bat buoc)","Vat ly","Hoa hoc","Sinh hoc","CNNN"]
                          .map(s=><td key={s} style={S.td}>{row[`${s}_score`]??0}</td>)}
                        <td style={{...S.td,fontWeight:"bold",background:tbg}}>{total}</td>
                        <td style={S.td}>
                          <button style={S.btnView} onClick={e=>{e.stopPropagation();setDetailRow(row);}}>
                            🔍 Xem
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div style={S.actions}>
              <a href={`${API}/download/${result.job_id}`} style={S.btnPrimary}>⬇️ Tải Excel</a>
              <button style={S.btnSecondary}
                onClick={()=>{setResult(null);setImages([]);setTab("upload");}}>
                🔄 Chấm lại
              </button>
            </div>
          </div>
        )}

        {tab==="result"&&!result&&(
          <div style={{textAlign:"center",padding:60,color:"#aaa"}}>
            📭 Chưa có kết quả. Hãy upload ảnh và nhập đáp án trước.
          </div>
        )}
      </div>

      {/* FIX: truyền result.answers thay vì result?.answers (undefined trước đây) */}
      {detailRow&&(
        <DetailModal
          row={detailRow}
          answers={result?.answers || {}}
          onClose={()=>setDetailRow(null)}
        />
      )}
    </div>
  );
}

const S = {
  app:       {fontFamily:"'Segoe UI',sans-serif",maxWidth:1200,margin:"0 auto",padding:"0 16px 40px"},
  header:    {background:"linear-gradient(135deg,#1f4e79,#2e75b6)",color:"#fff",padding:"22px 30px",borderRadius:"0 0 16px 16px",marginBottom:22},
  title:     {margin:0,fontSize:21,fontWeight:700},
  subtitle:  {margin:"4px 0 0",opacity:.85,fontSize:13},
  tabs:      {display:"flex",gap:8,marginBottom:18},
  tab:       {padding:"9px 18px",border:"2px solid #1f4e79",borderRadius:8,background:"#fff",color:"#1f4e79",cursor:"pointer",fontWeight:600,fontSize:13,position:"relative"},
  tabActive: {background:"#1f4e79",color:"#fff"},
  badge:     {background:"#e8a000",color:"#fff",borderRadius:10,padding:"1px 6px",fontSize:11,marginLeft:6},
  body:      {background:"#fff",borderRadius:12,padding:22,boxShadow:"0 2px 12px #0001"},
  dropzone:  {border:"2px dashed #2e75b6",borderRadius:12,padding:"44px 24px",textAlign:"center",cursor:"pointer",background:"#f0f7ff",marginBottom:14},
  fileList:  {background:"#f9f9f9",borderRadius:8,padding:14,marginBottom:14},
  fileItem:  {display:"flex",justifyContent:"space-between",alignItems:"center",padding:"5px 0",borderBottom:"1px solid #eee"},
  removeBtn: {background:"none",border:"none",color:"#e00",cursor:"pointer",fontSize:16},
  section:   {marginBottom:16,padding:14,background:"#f8faff",borderRadius:8,border:"1px solid #d0e4f7"},
  secTitle:  {margin:"0 0 10px",color:"#1f4e79",fontSize:14},
  ansGrid:   {display:"flex",flexWrap:"wrap",gap:8},
  ansItem:   {display:"flex",flexDirection:"column",alignItems:"center",gap:3},
  qLabel:    {fontSize:11,color:"#666",fontWeight:600},
  sel:       {width:52,padding:"5px 2px",borderRadius:6,border:"1px solid #ccc",fontSize:14,textAlign:"center",cursor:"pointer"},
  numIn:     {width:70,padding:"5px 8px",borderRadius:6,border:"1px solid #aaa",fontSize:14},
  scoringBox:{background:"#fff9e6",border:"1px solid #ffe066",borderRadius:8,padding:14,marginBottom:16},
  actions:   {display:"flex",gap:10,marginTop:16,flexWrap:"wrap",alignItems:"center"},
  btnPrimary:{background:"#1f4e79",color:"#fff",border:"none",padding:"11px 26px",borderRadius:8,cursor:"pointer",fontSize:14,fontWeight:600,textDecoration:"none",display:"inline-block"},
  btnSecondary:{background:"#fff",color:"#1f4e79",border:"2px solid #1f4e79",padding:"9px 22px",borderRadius:8,cursor:"pointer",fontSize:14,fontWeight:600},
  btnSmall:  {background:"#f0f7ff",color:"#1f4e79",border:"1px solid #2e75b6",padding:"6px 12px",borderRadius:6,cursor:"pointer",fontSize:12,fontWeight:600},
  btnDanger: {background:"#fff0f0",color:"#c00",border:"1px solid #faa",padding:"5px 12px",borderRadius:6,cursor:"pointer",fontSize:12},
  btnView:   {background:"#f0f7ff",color:"#1f4e79",border:"1px solid #2e75b6",padding:"3px 10px",borderRadius:5,cursor:"pointer",fontSize:12},
  error:     {background:"#ffc7ce",border:"1px solid #e00",borderRadius:8,padding:"10px 14px",marginBottom:12,color:"#900",fontSize:13},
  statsRow:  {display:"flex",gap:10,flexWrap:"wrap",marginBottom:14},
  statCard:  {background:"#f0f7ff",border:"1px solid #2e75b6",borderRadius:8,padding:"10px 14px",textAlign:"center",minWidth:80,flex:1},
  statLabel: {fontSize:11,color:"#555",fontWeight:600},
  statVal:   {fontSize:20,fontWeight:700,color:"#1f4e79"},
  statSub:   {fontSize:10,color:"#888"},
  table:     {width:"100%",borderCollapse:"collapse",fontSize:13},
  th:        {background:"#1f4e79",color:"#fff",padding:"9px 8px",textAlign:"center",whiteSpace:"nowrap"},
  td:        {padding:"7px 8px",textAlign:"center",border:"1px solid #e8e8e8"},
  trEven:    {background:"#fff"},
  trOdd:     {background:"#f7f9ff"},
  // Modal
  overlay:   {position:"fixed",inset:0,background:"#0008",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center",padding:12},
  modal:     {background:"#fff",borderRadius:14,width:"100%",maxWidth:1080,maxHeight:"94vh",overflow:"hidden",display:"flex",flexDirection:"column",boxShadow:"0 8px 40px #0005"},
  mHead:     {background:"linear-gradient(135deg,#1f4e79,#2e75b6)",color:"#fff",padding:"14px 20px",display:"flex",justifyContent:"space-between",alignItems:"center"},
  closeBtn:  {background:"none",border:"none",color:"#fff",fontSize:20,cursor:"pointer"},
  mBody:     {padding:18,overflowY:"auto",flex:1},
  summRow:   {display:"flex",gap:10,marginBottom:16,flexWrap:"wrap"},
  sumCard:   {flex:1,minWidth:80,padding:"10px 10px",borderRadius:8,textAlign:"center"},
  mCols:     {display:"flex",gap:18,flexWrap:"wrap"},
  mSubTitle: {margin:"0 0 10px",fontSize:13,color:"#1f4e79",borderBottom:"2px solid #e0ecf8",paddingBottom:5},
};