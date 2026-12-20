<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SES-G | Transmissão da Apuração</title>
<link rel="stylesheet" href="style.css">
<style>
body{background:#101827;color:#fff}
.broadcast{max-width:1280px;margin:32px auto;padding:20px}
.broadcast-header{text-align:center;border-bottom:1px solid #344054;padding:24px}
.broadcast-header .badge{background:#b42318;color:#fff;padding:8px 15px;border-radius:5px;font-weight:800;letter-spacing:1px}
.broadcast-header h1{font-size:clamp(25px,5vw,42px);margin:20px 0 8px}
.office-title{text-align:center;margin:28px 0}
.office-title h2{font-size:30px;margin:10px 0 4px}
.broadcast-grid{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(300px,.9fr);gap:22px;align-items:start}
.broadcast-candidate{display:grid;grid-template-columns:80px 84px 1fr 130px;align-items:center;gap:16px;background:#1d2939;padding:16px;margin:12px 0;border-radius:12px;border:1px solid #344054}
.broadcast-candidate img{width:76px;height:76px;object-fit:cover;border-radius:9px}
.candidate-number{font-size:22px;font-weight:bold;text-align:center;color:#f2d58f}
.candidate-name{font-size:19px;font-weight:bold}
.candidate-party{color:#b9c4d3;font-size:13px}
.candidate-votes{text-align:right;font-size:22px;font-weight:bold}
.candidate-votes small{display:block;font-size:13px;color:#a6f4c5}
.bar-bg{height:12px;background:#344054;border-radius:20px;overflow:hidden;margin-top:10px}
.bar-fill{height:100%;width:0;background:#12b76a;transition:width .25s linear}
.broadcast-summary{display:flex;justify-content:center;gap:25px;flex-wrap:wrap;margin:22px 0;color:#d0d5dd}
.broadcast-actions{text-align:center;margin:32px}
.broadcast-actions button{padding:15px 28px;font-size:16px;margin:8px}
.broadcast-final{text-align:center;padding:35px;background:#1d2939;border-radius:15px;border:1px solid #344054}
.broadcast-final h2{font-size:34px;margin-top:0}
.broadcast-winner{padding:18px;border-bottom:1px solid #475467}
.broadcast-error{text-align:center;padding:40px;color:#fda29b;background:#1d2939;border-radius:12px;margin-top:24px}
.map-card{background:#1d2939;border:1px solid #344054;border-radius:14px;padding:16px}
.map-disclaimer{background:#3a2809;border:1px solid #d99b26;color:#fde68a;font-size:11px;font-weight:800;padding:10px 12px;border-radius:8px;line-height:1.45;text-align:center}
.map-header{display:flex;justify-content:space-between;align-items:center;margin:12px 0 8px;gap:8px;flex-wrap:wrap}
.map-svg-wrap{background:#0b1220;border-radius:10px;padding:8px;border:1px solid #293548}
.map-svg-wrap svg{width:100%;height:auto;display:block}
.map-legend{display:flex;flex-wrap:wrap;gap:10px;margin-top:12px}
.map-legend-item{display:flex;align-items:center;gap:7px;font-size:12px;color:#e4e7ec}
.map-swatch{width:13px;height:13px;border-radius:3px;flex-shrink:0}
.map-fallback{color:#cbd5e1;font-size:13px;margin:14px 0 4px;text-align:center}
@media(max-width:960px){
.broadcast-grid{grid-template-columns:1fr}
}
@media(max-width:650px){
.broadcast-candidate{grid-template-columns:64px 1fr;gap:10px}
.broadcast-candidate img{width:64px;height:64px}
.candidate-number{grid-column:1}
.candidate-info{grid-column:2}
.candidate-votes{grid-column:1/-1;text-align:left}
}
</style>
</head>
<body>
<header>
  <div class="brand">
    <div class="seal">SG</div>
    <div><b>SES-G</b><small>Transmissão da apuração</small></div>
  </div>
  <a href="index.html">Portal do eleitor</a>
</header>

<main class="broadcast">
  <div class="broadcast-header">
    <span class="badge">TRANSMISSÃO DA APURAÇÃO</span>
    <h1>Apuração eleitoral</h1>
    <p id="electionName">Carregando eleição...</p>
    <p id="broadcastStatus">Aguardando dados oficiais da apuração.</p>
  </div>

  <section id="broadcastContent"></section>

  <div class="broadcast-actions" id="broadcastActions"></div>
</main>

<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
<script src="config.js"></script>
<script src="broadcast-map.js"></script>
<script src="apuracao.js"></script>
</body>
</html>
