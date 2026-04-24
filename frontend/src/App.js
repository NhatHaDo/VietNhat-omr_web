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

const normKey = k => k.replace(/(\d+)$/, (_, n) => String(parseInt(n)));
const makeEmpty = () => Object.fromEntries(ALL_Q.map(q=>[q,""]));

function classify(student, correct) {
  if (!student) return "empty";
  if (student.length > 1) return "invalid";
  if (student === correct) return "correct";
  return "wrong";
}

function analyzeErrors(rows) {
  return rows.map(row => {
    let invalidCount = 0, emptyCount = 0;
    const invalidQuestions = [], emptyQuestions = [];

    Object.entries(SECTIONS).forEach(([sec, qs]) => {
      qs.forEach((q, i) => {
        const nk = normKey(q);
        const val = (row[nk] || "").trim().toUpperCase();
        if (val.length > 1) { invalidCount++; invalidQuestions.push({ sec, num: i+1, val }); }
        else if (!val)      { emptyCount++;   emptyQuestions.push({ sec, num: i+1 }); }
      });
    });

    const severity =
      invalidCount >= 3 ? "high"   :
      invalidCount > 0  ? "medium" :
      emptyCount > 10   ? "low"    : "ok";

    return { ...row, invalidCount, emptyCount, invalidQuestions, emptyQuestions, severity };
  });
}

// ── Modal chi tiết ───────────────────────────────────────────────────────────
// allowEdit=true  → sửa được wrong / invalid / empty  (KHÔNG sửa correct)
// allowEdit=false → chỉ xem
function DetailModal({ row, answers, corrections, onCorrect, onClose, allowEdit }) {
  const merged = { ...answers, ...corrections };

  const allQs = Object.entries(SECTIONS).flatMap(([sec, qs]) =>
    qs.map((q, i) => {
      const nk      = normKey(q);
      const student = (row[nk] || "").trim().toUpperCase();
      const correct = (merged[nk] || "").toUpperCase();
      return { sec, q, nk, i: i+1, student, correct, status: classify(student, correct) };
    })
  );
  const counts = allQs.reduce((a,q) => ({...a, [q.status]:(a[q.status]||0)+1}), {});
  const sbd   = [1,2,3,4].map(j=>row[`sbd${j}`]||"").join("");
  const made  = [1,2,3].map(j=>row[`made${j}`]||"").join("");
  const cathi = row["cathi1"] || "—";

  return (
    <div style={S.overlay} onClick={onClose}>
      <div style={S.modal} onClick={e=>e.stopPropagation()}>
        <div style={S.mHead}>
          <div>
            <div style={{fontWeight:700,fontSize:15}}>📋 {row.file_id}</div>
            <div style={{fontSize:12,opacity:.85,marginTop:2}}>
              SBD: <b>{sbd}</b> &nbsp;|&nbsp; Mã đề: <b>{made}</b> &nbsp;|&nbsp; Ca thi: <b>{cathi}</b>
              {allowEdit && (
                <span style={{marginLeft:10,background:"#fff3",padding:"1px 8px",borderRadius:10,fontSize:11}}>
                  ✏️ Click câu <span style={{color:"#ffd"}}>sai / bỏ trống / không hợp lệ</span> để sửa
                </span>
              )}
            </div>
          </div>
          <button style={S.closeBtn} onClick={onClose}>✕</button>
        </div>

        <div style={S.mBody}>
          <div style={S.summRow}>
            {[
              ["✅ Đúng",          counts.correct||0,  "#c6efce","#276221"],
              ["❌ Sai",           counts.wrong||0,    "#ffc7ce","#9c0006"],
              ["— Bỏ trống",      counts.empty||0,    "#ffeb9c","#7d6608"],
              ["⚠️ Không hợp lệ", counts.invalid||0,  "#f4ccff","#6a0dad"],
              ["🏆 Tổng điểm",    parseFloat(row.TOTAL||0),"#dbeafe","#1e40af"],
            ].map(([label,val,bg,color])=>(
              <div key={label} style={{...S.sumCard,background:bg,color}}>
                <div style={{fontSize:22,fontWeight:700}}>{val}</div>
                <div style={{fontSize:11,marginTop:2}}>{label}</div>
              </div>
            ))}
          </div>

          <div style={S.mCols}>
            <div style={{flex:"0 0 460px",minWidth:0}}>
              <h4 style={S.mSubTitle}>
                Chi tiết từng câu
                {allowEdit && (
                  <span style={{fontWeight:400,fontSize:11,color:"#888",marginLeft:6}}>
                    (click câu ❌ sai / — trống / ⚠️ invalid để sửa)
                  </span>
                )}
              </h4>
              {Object.entries(SECTIONS).map(([sec,qs])=>{
                const secQs = allQs.filter(q=>q.sec===sec);
                return (
                  <div key={sec} style={{marginBottom:14}}>
                    <div style={{fontSize:12,fontWeight:700,color:"#555",marginBottom:6}}>{sec}</div>
                    <div style={{display:"flex",flexWrap:"wrap",gap:5}}>
                      {secQs.map(({q,nk,i,student,correct,status})=>{
                        const styleMap={
                          correct:{bg:"#c6efce",bd:"#4caf50",tx:"#276221"},
                          wrong:  {bg:"#ffc7ce",bd:"#f44336",tx:"#9c0006"},
                          empty:  {bg:"#f5f5f5",bd:"#ccc",   tx:"#999"  },
                          invalid:{bg:"#f4ccff",bd:"#9c27b0",tx:"#6a0dad"},
                        };
                        const c = styleMap[status];

                        // 🔑 Chỉ sửa wrong / invalid / empty — KHÔNG sửa correct
                        const isEditable = allowEdit && status !== "correct";
                        const corrected  = corrections && corrections[nk];

                        return (
                          <div key={q}
                            title={isEditable ? `Câu ${i}: click để đổi đáp án` : undefined}
                            style={{
                              width:46, padding:"5px 3px", borderRadius:7,
                              background: corrected ? "#e8f4ff" : c.bg,
                              border: `${isEditable?"2px":"1px"} solid ${corrected?"#2e75b6":c.bd}`,
                              textAlign:"center",
                              cursor: isEditable ? "pointer" : "default",
                              position:"relative",
                              transition:"opacity .12s",
                            }}
                            onMouseEnter={e=>{ if(isEditable) e.currentTarget.style.opacity=".7"; }}
                            onMouseLeave={e=>{ if(isEditable) e.currentTarget.style.opacity="1"; }}
                            onClick={()=>{
                              if(!isEditable) return;
                              const opts = ["A","B","C","D",""];
                              const cur  = corrections?.[nk] ?? (student.length===1 ? student : "");
                              const next = opts[(opts.indexOf(cur)+1) % opts.length];
                              onCorrect(nk, next);
                            }}
                          >
                            <div style={{fontSize:10,color:"#666"}}>C{i}</div>
                            <div style={{fontSize:14,fontWeight:700,color:corrected?"#1f4e79":c.tx}}>
                              {corrected || student || "—"}
                            </div>
                            {status!=="correct" && correct && (
                              <div style={{fontSize:9,color:"#555",lineHeight:1}}>({correct})</div>
                            )}
                            {corrected && (
                              <div style={{
                                position:"absolute",top:-4,right:-4,
                                background:"#2e75b6",color:"#fff",
                                borderRadius:"50%",width:12,height:12,
                                fontSize:8,display:"flex",alignItems:"center",justifyContent:"center"
                              }}>✓</div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div style={{flex:1,minWidth:260}}>
              <h4 style={S.mSubTitle}>Phiếu đã nhận dạng</h4>
              {row.checked_image
                ? <img src={`data:image/jpeg;base64,${row.checked_image}`}
                    alt="Phiếu đã chấm"
                    style={{width:"100%",borderRadius:8,border:"1px solid #ddd",boxShadow:"0 2px 8px #0002"}}/>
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

function SeverityBadge({ severity }) {
  const map = {
    high:   { label:"🔴 Nghiêm trọng", bg:"#ffc7ce", color:"#9c0006" },
    medium: { label:"🟡 Cần xem",      bg:"#ffeb9c", color:"#7d6608" },
    low:    { label:"🟢 Ít bỏ trống",  bg:"#c6efce", color:"#276221" },
    ok:     { label:"✅ Ổn",            bg:"#e8f4ff", color:"#1f4e79" },
  };
  const m = map[severity] || map.ok;
  return (
    <span style={{background:m.bg,color:m.color,borderRadius:12,padding:"2px 10px",fontSize:12,fontWeight:600}}>
      {m.label}
    </span>
  );
}

// ── Tab: Error Check ─────────────────────────────────────────────────────────
function ErrorCheckTab({ result, answers }) {
  const [filter,      setFilter]      = useState("all");
  const [detailRow,   setDetailRow]   = useState(null);
  const [corrections, setCorrections] = useState({});
  const [saved,       setSaved]       = useState({});

  if (!result) return (
    <div style={{textAlign:"center",padding:60,color:"#aaa"}}>
      📭 Chưa có kết quả. Hãy chấm điểm trước ở tab <b>Đáp Án</b>.
    </div>
  );

  const analyzed = analyzeErrors(result.rows);
  const problems = analyzed.filter(r => r.severity !== "ok");
  const shown =
    filter === "all"  ? analyzed :
    filter === "ok"   ? analyzed.filter(r => r.severity === "ok") :
    analyzed.filter(r => r.severity === filter);

  const totalInvalid = problems.reduce((s,r)=>s+r.invalidCount, 0);
  const totalEmpty   = problems.reduce((s,r)=>s+r.emptyCount,   0);

  const handleCorrect = (fileId, nk, val) => {
    setCorrections(prev => ({
      ...prev,
      [fileId]: { ...(prev[fileId]||{}), [nk]: val }
    }));
  };

  const handleSave = (fileId) => {
    setSaved(prev => ({ ...prev, [fileId]: true }));
    setTimeout(()=>setSaved(prev=>({...prev,[fileId]:false})), 2000);
  };

  return (
    <div>
      {/* Tổng quan */}
      <div style={{display:"flex",gap:12,marginBottom:18,flexWrap:"wrap"}}>
        {[
          ["⚠️ Phiếu cần xem",  problems.length,      "#fff3cd","#856404"],
          ["🚫 Câu tô nhiều ô", totalInvalid,          "#f8d7da","#721c24"],
          ["○ Câu bỏ trống",    totalEmpty,            "#fff3cd","#856404"],
          ["📋 Tổng phiếu",     result.rows.length,    "#d1ecf1","#0c5460"],
        ].map(([label,val,bg,color])=>(
          <div key={label} style={{background:bg,color,borderRadius:10,padding:"12px 18px",flex:1,minWidth:120,textAlign:"center"}}>
            <div style={{fontSize:24,fontWeight:700}}>{val}</div>
            <div style={{fontSize:12,marginTop:2}}>{label}</div>
          </div>
        ))}
      </div>

      {/* Filter bar — bao gồm "Tất cả" và "✅ Ổn" */}
      <div style={{display:"flex",gap:8,marginBottom:14,alignItems:"center",flexWrap:"wrap"}}>
        <span style={{fontSize:13,fontWeight:600,color:"#555"}}>Lọc:</span>
        {[
          ["all",    `📋 Tất cả (${analyzed.length})`],
          ["high",   `🔴 Nghiêm trọng (${analyzed.filter(r=>r.severity==="high").length})`],
          ["medium", `🟡 Cần xem (${analyzed.filter(r=>r.severity==="medium").length})`],
          ["low",    `🟢 Ít bỏ trống (${analyzed.filter(r=>r.severity==="low").length})`],
          ["ok",     `✅ Ổn (${analyzed.filter(r=>r.severity==="ok").length})`],
        ].map(([val,label])=>(
          <button key={val}
            style={{...S.btnSmall, ...(filter===val?{background:"#1f4e79",color:"#fff",borderColor:"#1f4e79"}:{})}}
            onClick={()=>setFilter(val)}>
            {label}
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <div style={{textAlign:"center",padding:48,background:"#f0fff4",borderRadius:12,border:"1px solid #b7efc9"}}>
          <div style={{fontSize:48}}>🎉</div>
          <div style={{fontWeight:700,fontSize:16,marginTop:8,color:"#276221"}}>Không có phiếu nào trong bộ lọc này!</div>
        </div>
      ) : (
        <>
          <div style={{display:"flex",flexDirection:"column",gap:10}}>
            {shown.map((row,i)=>{
              const sbd    = [1,2,3,4].map(j=>row[`sbd${j}`]||"").join("");
              const fileId = row.file_id;
              const corr   = corrections[fileId] || {};
              const numCorr= Object.keys(corr).length;

              return (
                <div key={i} style={{
                  background:"#fff",border:"1px solid #e0e0e0",borderRadius:10,
                  padding:"14px 16px",display:"flex",alignItems:"center",
                  gap:14,flexWrap:"wrap",
                  borderLeft:`4px solid ${
                    row.severity==="high"   ? "#f44336" :
                    row.severity==="medium" ? "#ff9800" :
                    row.severity==="low"    ? "#4caf50" : "#2196f3"
                  }`
                }}>
                  <div style={{flex:1,minWidth:160}}>
                    <div style={{fontWeight:700,fontSize:14,color:"#1f4e79"}}>{fileId}</div>
                    <div style={{fontSize:12,color:"#666",marginTop:2}}>SBD: <b>{sbd||"—"}</b></div>
                  </div>

                  <SeverityBadge severity={row.severity}/>

                  <div style={{display:"flex",gap:8,fontSize:12,color:"#666",flexWrap:"wrap"}}>
                    {row.invalidCount>0 && (
                      <span style={{background:"#f4ccff",color:"#6a0dad",borderRadius:8,padding:"2px 8px"}}>
                        🚫 {row.invalidCount} câu không hợp lệ → tính bỏ trống
                      </span>
                    )}
                    {row.emptyCount>0 && (
                      <span style={{background:"#ffeb9c",color:"#7d6608",borderRadius:8,padding:"2px 8px"}}>
                        ○ {row.emptyCount} câu trống
                      </span>
                    )}
                    {numCorr>0 && (
                      <span style={{background:"#dbeafe",color:"#1e40af",borderRadius:8,padding:"2px 8px"}}>
                        ✏️ {numCorr} đã sửa
                      </span>
                    )}
                  </div>

                  <div style={{display:"flex",gap:8}}>
                    <button style={S.btnSmall} onClick={()=>setDetailRow(row)}>
                      🔍 Xem & Sửa
                    </button>
                    {numCorr>0 && (
                      <button style={{...S.btnSmall,background:saved[fileId]?"#c6efce":"#f0f7ff",color:saved[fileId]?"#276221":"#1f4e79"}}
                        onClick={()=>handleSave(fileId)}>
                        {saved[fileId]?"✅ Đã lưu":"💾 Lưu sửa"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div style={{marginTop:16,padding:12,background:"#f0f7ff",borderRadius:8,border:"1px solid #d0e4f7",fontSize:12,color:"#555"}}>
            <b>💡 Hướng dẫn:</b> Câu <b>không hợp lệ</b> (tô nhiều ô, dấu tích...) tự động tính là <b>bỏ trống</b>.
            Nhấn <b>Xem & Sửa</b> để chỉnh thủ công câu <b>sai / bỏ trống / không hợp lệ</b>
            (click câu → A/B/C/D hoặc bỏ trống). Câu <b>đúng</b> không thể sửa.
          </div>
        </>
      )}

      {detailRow && (
        <DetailModal
          row={detailRow}
          answers={answers}
          corrections={corrections[detailRow.file_id] || {}}
          onCorrect={(nk, val) => handleCorrect(detailRow.file_id, nk, val)}
          onClose={()=>setDetailRow(null)}
          allowEdit={true}
        />
      )}
    </div>
  );
}

// ── Tab: Detection Settings ──────────────────────────────────────────────────
function DetectionSettingsTab() {
  const defaults = {
    GLOBAL_THRESHOLD_VALUE: 200,
    MIN_JUMP:               155,
    JUMP_DELTA:              20,
    MIN_GAP:                 30,
    auto_align:             false,
    save_detections:        true,
  };

  const descriptions = {
    GLOBAL_THRESHOLD_VALUE: { label:"Ngưỡng sáng (Global Threshold)", unit:"0–255", help:"Pixel sáng hơn giá trị này được coi là 'không tô'. Giảm nếu phiếu bị quét tối." },
    MIN_JUMP:               { label:"Độ nhảy tối thiểu (Min Jump)",   unit:"0–255", help:"Độ chênh lệch tối thiểu giữa ô tô và ô trống. Tăng nếu nhận sai ô chưa tô." },
    JUMP_DELTA:             { label:"Biên độ nhảy (Jump Delta)",       unit:"0–100", help:"Biên độ cho phép khi phát hiện 'nhảy'. Giảm nếu bỏ sót ô đã tô nhẹ." },
    MIN_GAP:                { label:"Khoảng cách tối thiểu (Min Gap)", unit:"pixel", help:"Khoảng cách tối thiểu giữa các bong bóng." },
  };

  const [cfg,    setCfg]    = useState({ ...defaults });
  const [status, setStatus] = useState("");

  const setVal = (key, val) => setCfg(p => ({ ...p, [key]: val }));

  const save = async () => {
    setStatus("saving");
    try {
      const res = await fetch(`${API}/config`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cfg),
      });
      if (!res.ok) throw new Error();
      setStatus("saved");
      setTimeout(()=>setStatus(""), 3000);
    } catch {
      setStatus("error");
      setTimeout(()=>setStatus(""), 3000);
    }
  };

  const reset = () => { setCfg({ ...defaults }); setStatus(""); };

  return (
    <div>
      <div style={{marginBottom:16,padding:14,background:"#fff3cd",borderRadius:8,border:"1px solid #ffc107",fontSize:13}}>
        <b>⚙️ Lưu ý:</b> Thay đổi ở đây áp dụng cho lần chấm <b>tiếp theo</b>.
      </div>

      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:16,marginBottom:20}}>
        {Object.entries(descriptions).map(([key, desc])=>(
          <div key={key} style={{background:"#f8faff",borderRadius:10,padding:16,border:"1px solid #d0e4f7"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}>
              <label style={{fontSize:13,fontWeight:700,color:"#1f4e79"}}>{desc.label}</label>
              <input type="number" value={cfg[key]}
                style={{width:60,textAlign:"center",border:"1px solid #2e75b6",borderRadius:6,padding:"3px 6px",fontWeight:700,color:"#1f4e79"}}
                onChange={e=>setVal(key, parseFloat(e.target.value))}/>
            </div>
            <input type="range" min={0} max={255} step={1} value={cfg[key]}
              style={{width:"100%",accentColor:"#2e75b6"}}
              onChange={e=>setVal(key, parseFloat(e.target.value))}/>
            <div style={{display:"flex",justifyContent:"space-between",fontSize:10,color:"#aaa",marginTop:2}}>
              <span>0</span><span style={{color:"#777",fontSize:11}}>{desc.unit}</span><span>255</span>
            </div>
            <div style={{fontSize:11,color:"#666",marginTop:8,lineHeight:1.5}}>💡 {desc.help}</div>
          </div>
        ))}
      </div>

      <div style={{display:"flex",gap:12,marginBottom:20,flexWrap:"wrap"}}>
        {[
          ["auto_align",      "🔄 Tự động căn chỉnh (AutoAlign)", "Tự động chỉnh khi ảnh bị lệch/nghiêng"],
          ["save_detections", "💾 Lưu ảnh đã xử lý",              "Giữ lại ảnh CheckedOMR để xem lại"],
        ].map(([key, label, help])=>(
          <div key={key} style={{
            flex:1,minWidth:220,background:"#f8faff",borderRadius:10,padding:14,
            border:`2px solid ${cfg[key]?"#2e75b6":"#d0e4f7"}`,cursor:"pointer",transition:"all .15s"
          }} onClick={()=>setVal(key, !cfg[key])}>
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between"}}>
              <span style={{fontSize:13,fontWeight:700,color:"#1f4e79"}}>{label}</span>
              <div style={{width:40,height:22,borderRadius:11,background:cfg[key]?"#2e75b6":"#ccc",position:"relative",transition:"background .2s"}}>
                <div style={{position:"absolute",top:3,left:cfg[key]?20:3,width:16,height:16,borderRadius:"50%",background:"#fff",transition:"left .2s",boxShadow:"0 1px 3px #0003"}}/>
              </div>
            </div>
            <div style={{fontSize:11,color:"#666",marginTop:6}}>{help}</div>
          </div>
        ))}
      </div>

      <div style={{marginBottom:20}}>
        <div style={{fontSize:13,fontWeight:700,color:"#555",marginBottom:10}}>⚡ Cài đặt nhanh:</div>
        <div style={{display:"flex",gap:10,flexWrap:"wrap"}}>
          {[
            { label:"📱 Chụp điện thoại", values:{GLOBAL_THRESHOLD_VALUE:180,MIN_JUMP:120,JUMP_DELTA:15,MIN_GAP:25} },
            { label:"🖨️ Scanner tốt",     values:{GLOBAL_THRESHOLD_VALUE:210,MIN_JUMP:165,JUMP_DELTA:22,MIN_GAP:32} },
            { label:"📄 Photocopy cũ",    values:{GLOBAL_THRESHOLD_VALUE:160,MIN_JUMP:100,JUMP_DELTA:12,MIN_GAP:20} },
            { label:"🔄 Mặc định",        values:defaults },
          ].map(preset=>(
            <button key={preset.label} style={S.btnSmall} onClick={()=>setCfg(p=>({...p,...preset.values}))}>
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      <div style={{display:"flex",gap:10,alignItems:"center"}}>
        <button style={S.btnPrimary} onClick={save} disabled={status==="saving"}>
          {status==="saving"?"⏳ Đang lưu...":status==="saved"?"✅ Đã lưu!":status==="error"?"❌ Lỗi":"💾 Lưu cài đặt"}
        </button>
        <button style={S.btnSecondary} onClick={reset}>🔄 Khôi phục mặc định</button>
        {status==="saved" && <span style={{color:"#276221",fontSize:13,fontWeight:600}}>✅ Đã lưu — áp dụng lần chấm tiếp theo</span>}
        {status==="error" && <span style={{color:"#9c0006",fontSize:13}}>⚠️ Không kết nối được server.</span>}
      </div>

      <div style={{marginTop:24,padding:16,background:"#f9f9f9",borderRadius:10,border:"1px solid #e0e0e0"}}>
        <div style={{fontWeight:700,fontSize:13,marginBottom:10,color:"#333"}}>📖 Hướng dẫn debug:</div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,fontSize:12,color:"#555"}}>
          {[
            ["Nhận sai ô chưa tô","Tăng MIN_JUMP (+10–20)"],
            ["Bỏ sót ô đã tô","Giảm MIN_JUMP (−10–20)"],
            ["Phiếu tối → nhiều invalid","Giảm GLOBAL_THRESHOLD (−20–40)"],
            ["Phiếu sáng → bỏ trống nhiều","Tăng GLOBAL_THRESHOLD (+20)"],
            ["Ảnh lệch/xoay","Bật AutoAlign"],
            ["Chạy chậm","Tắt Lưu ảnh đã xử lý"],
          ].map(([prob,sol])=>(
            <div key={prob} style={{display:"flex",gap:8,padding:"6px 10px",background:"#fff",borderRadius:6,border:"1px solid #eee"}}>
              <span style={{color:"#f44336",flexShrink:0}}>→</span>
              <div><b>{prob}:</b> {sol}</div>
            </div>
          ))}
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

  const errorCount = result
    ? analyzeErrors(result.rows).filter(r=>r.severity!=="ok").length
    : 0;

  const TABS = [
    ["upload", "📁 Upload Ảnh"],
    ["key",    "✏️ Đáp Án"],
    ["result", "📊 Kết Quả"],
    ["errors", "⚠️ Kiểm tra & Sửa"],
    ["detect", "⚙️ Detection"],
  ];

  return (
    <div style={S.app}>
      <header style={S.header}>
        <h1 style={S.title}>🎓 VJU OMR — Chấm Phiếu Trắc Nghiệm</h1>
        <p style={S.subtitle}>Trường Đại học Việt Nhật</p>
      </header>

      <div style={S.tabs}>
        {TABS.map(([id,lb])=>(
          <button key={id} style={{...S.tab,...(tab===id?S.tabActive:{})}} onClick={()=>setTab(id)}>
            {lb}
            {id==="upload"&&images.length>0 &&<span style={S.badge}>{images.length}</span>}
            {id==="key"   &&filledCount>0   &&<span style={S.badge}>{filledCount}/{ALL_Q.length}</span>}
            {id==="errors"&&errorCount>0    &&<span style={{...S.badge,background:"#e53935"}}>{errorCount}</span>}
          </button>
        ))}
      </div>

      <div style={S.body}>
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

            {errorCount > 0 && (
              <div style={{marginBottom:12,padding:"10px 14px",background:"#fff3cd",borderRadius:8,border:"1px solid #ffc107",display:"flex",alignItems:"center",justifyContent:"space-between"}}>
                <span style={{fontSize:13}}>⚠️ <b>{errorCount} phiếu</b> có lỗi đọc — kiểm tra trước khi tải Excel!</span>
                <button style={{...S.btnSmall,borderColor:"#ffc107",color:"#856404"}} onClick={()=>setTab("errors")}>
                  Kiểm tra ngay →
                </button>
              </div>
            )}

            <p style={{fontSize:12,color:"#888",margin:"0 0 8px"}}>👆 Click vào hàng để xem chi tiết (chỉ đọc — vào tab Kiểm tra & Sửa để chỉnh)</p>
            <div style={{overflowX:"auto"}}>
              <table style={S.table}>
                <thead><tr>
                  {["STT","File","SBD","Mã đề","Ca thi","Toán","PTBV","Vật lý","Hóa","Sinh","CNNN","TỔNG",""].map(h=>(
                    <th key={h} style={S.th}>{h}</th>
                  ))}
                </tr></thead>
                <tbody>
                  {result.rows.map((row,i)=>{
                    const sbd=   [1,2,3,4].map(j=>row[`sbd${j}`]||"").join("");
                    const made=  [1,2,3].map(j=>row[`made${j}`]||"").join("");
                    const cathi= row["cathi1"]||"";
                    const total= parseFloat(row.TOTAL||0);
                    const tbg=   total>=15?"#c6efce":total>=8?"#ffeb9c":"#ffc7ce";
                    const analyzed = analyzeErrors([row])[0];
                    const hasError = analyzed.severity !== "ok";
                    return (
                      <tr key={i}
                        style={{...(i%2?S.trOdd:S.trEven),cursor:"pointer",outline:hasError?"2px solid #ff980044":"none"}}
                        onClick={()=>setDetailRow(row)}>
                        <td style={S.td}>{i+1}</td>
                        <td style={{...S.td,fontSize:11}}>
                          {row.file_id}
                          {hasError&&<span style={{marginLeft:4,fontSize:10,color:"#ff6f00"}}>⚠️</span>}
                        </td>
                        <td style={S.td}>{sbd}</td>
                        <td style={S.td}>{made}</td>
                        <td style={S.td}>{cathi}</td>
                        {["Toan (Bat buoc)","PTBV (Bat buoc)","Vat ly","Hoa hoc","Sinh hoc","CNNN"]
                          .map(s=><td key={s} style={S.td}>{row[`${s}_score`]??0}</td>)}
                        <td style={{...S.td,fontWeight:"bold",background:tbg}}>{total}</td>
                        <td style={S.td}>
                          <button style={S.btnView} onClick={e=>{e.stopPropagation();setDetailRow(row);}}>🔍 Xem</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div style={S.actions}>
              <a href={`${API}/download/${result.job_id}`} style={S.btnPrimary}>⬇️ Tải Excel</a>
              <button style={S.btnSecondary} onClick={()=>{setResult(null);setImages([]);setTab("upload");}}>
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

        {tab==="errors"&&(
          <ErrorCheckTab result={result} answers={result?.answers || {}}/>
        )}

        {tab==="detect"&&<DetectionSettingsTab/>}
      </div>

      {/* Modal từ tab Kết Quả: chỉ đọc (allowEdit=false) */}
      {detailRow&&(
        <DetailModal
          row={detailRow}
          answers={result?.answers || {}}
          corrections={{}}
          onCorrect={()=>{}}
          onClose={()=>setDetailRow(null)}
          allowEdit={false}
        />
      )}
    </div>
  );
}

const S = {
  app:        {fontFamily:"'Segoe UI',sans-serif",maxWidth:1200,margin:"0 auto",padding:"0 16px 40px"},
  header:     {background:"linear-gradient(135deg,#1f4e79,#2e75b6)",color:"#fff",padding:"22px 30px",borderRadius:"0 0 16px 16px",marginBottom:22},
  title:      {margin:0,fontSize:21,fontWeight:700},
  subtitle:   {margin:"4px 0 0",opacity:.85,fontSize:13},
  tabs:       {display:"flex",gap:6,marginBottom:18,flexWrap:"wrap"},
  tab:        {padding:"9px 16px",border:"2px solid #1f4e79",borderRadius:8,background:"#fff",color:"#1f4e79",cursor:"pointer",fontWeight:600,fontSize:13,position:"relative"},
  tabActive:  {background:"#1f4e79",color:"#fff"},
  badge:      {background:"#e8a000",color:"#fff",borderRadius:10,padding:"1px 6px",fontSize:11,marginLeft:6},
  body:       {background:"#fff",borderRadius:12,padding:22,boxShadow:"0 2px 12px #0001"},
  dropzone:   {border:"2px dashed #2e75b6",borderRadius:12,padding:"44px 24px",textAlign:"center",cursor:"pointer",background:"#f0f7ff",marginBottom:14},
  fileList:   {background:"#f9f9f9",borderRadius:8,padding:14,marginBottom:14},
  fileItem:   {display:"flex",justifyContent:"space-between",alignItems:"center",padding:"5px 0",borderBottom:"1px solid #eee"},
  removeBtn:  {background:"none",border:"none",color:"#e00",cursor:"pointer",fontSize:16},
  section:    {marginBottom:16,padding:14,background:"#f8faff",borderRadius:8,border:"1px solid #d0e4f7"},
  secTitle:   {margin:"0 0 10px",color:"#1f4e79",fontSize:14},
  ansGrid:    {display:"flex",flexWrap:"wrap",gap:8},
  ansItem:    {display:"flex",flexDirection:"column",alignItems:"center",gap:3},
  qLabel:     {fontSize:11,color:"#666",fontWeight:600},
  sel:        {width:52,padding:"5px 2px",borderRadius:6,border:"1px solid #ccc",fontSize:14,textAlign:"center",cursor:"pointer"},
  numIn:      {width:70,padding:"5px 8px",borderRadius:6,border:"1px solid #aaa",fontSize:14},
  scoringBox: {background:"#fff9e6",border:"1px solid #ffe066",borderRadius:8,padding:14,marginBottom:16},
  actions:    {display:"flex",gap:10,marginTop:16,flexWrap:"wrap",alignItems:"center"},
  btnPrimary: {background:"#1f4e79",color:"#fff",border:"none",padding:"11px 26px",borderRadius:8,cursor:"pointer",fontSize:14,fontWeight:600,textDecoration:"none",display:"inline-block"},
  btnSecondary:{background:"#fff",color:"#1f4e79",border:"2px solid #1f4e79",padding:"9px 22px",borderRadius:8,cursor:"pointer",fontSize:14,fontWeight:600},
  btnSmall:   {background:"#f0f7ff",color:"#1f4e79",border:"1px solid #2e75b6",padding:"6px 12px",borderRadius:6,cursor:"pointer",fontSize:12,fontWeight:600},
  btnDanger:  {background:"#fff0f0",color:"#c00",border:"1px solid #faa",padding:"5px 12px",borderRadius:6,cursor:"pointer",fontSize:12},
  btnView:    {background:"#f0f7ff",color:"#1f4e79",border:"1px solid #2e75b6",padding:"3px 10px",borderRadius:5,cursor:"pointer",fontSize:12},
  error:      {background:"#ffc7ce",border:"1px solid #e00",borderRadius:8,padding:"10px 14px",marginBottom:12,color:"#900",fontSize:13},
  statsRow:   {display:"flex",gap:10,flexWrap:"wrap",marginBottom:14},
  statCard:   {background:"#f0f7ff",border:"1px solid #2e75b6",borderRadius:8,padding:"10px 14px",textAlign:"center",minWidth:80,flex:1},
  statLabel:  {fontSize:11,color:"#555",fontWeight:600},
  statVal:    {fontSize:20,fontWeight:700,color:"#1f4e79"},
  statSub:    {fontSize:10,color:"#888"},
  table:      {width:"100%",borderCollapse:"collapse",fontSize:13},
  th:         {background:"#1f4e79",color:"#fff",padding:"9px 8px",textAlign:"center",whiteSpace:"nowrap"},
  td:         {padding:"7px 8px",textAlign:"center",border:"1px solid #e8e8e8"},
  trEven:     {background:"#fff"},
  trOdd:      {background:"#f7f9ff"},
  overlay:    {position:"fixed",inset:0,background:"#0008",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center",padding:12},
  modal:      {background:"#fff",borderRadius:14,width:"100%",maxWidth:1080,maxHeight:"94vh",overflow:"hidden",display:"flex",flexDirection:"column",boxShadow:"0 8px 40px #0005"},
  mHead:      {background:"linear-gradient(135deg,#1f4e79,#2e75b6)",color:"#fff",padding:"14px 20px",display:"flex",justifyContent:"space-between",alignItems:"center"},
  closeBtn:   {background:"none",border:"none",color:"#fff",fontSize:20,cursor:"pointer"},
  mBody:      {padding:18,overflowY:"auto",flex:1},
  summRow:    {display:"flex",gap:10,marginBottom:16,flexWrap:"wrap"},
  sumCard:    {flex:1,minWidth:80,padding:"10px 10px",borderRadius:8,textAlign:"center"},
  mCols:      {display:"flex",gap:18,flexWrap:"wrap"},
  mSubTitle:  {margin:"0 0 10px",fontSize:13,color:"#1f4e79",borderBottom:"2px solid #e0ecf8",paddingBottom:5},
};