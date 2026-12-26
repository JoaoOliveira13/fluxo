"""
Gerador de dados sintéticos — cliente de demonstração da Fluxo (varejista fictícia de tecnologia).

Produz uma base relacional realista (clientes, produtos, pedidos, itens, metas)
com sazonalidade, crescimento, mix de canais e comportamento de recompra.

Uso:
    python data/generate_data.py            # gera em data/raw/ e nexora/data/dataset.js
    python data/generate_data.py --seed 7   # outra base, mesmo comportamento

Somente biblioteca padrão — sem dependências.
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import random
from bisect import bisect
from datetime import date, datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw"
WEB_DATA = ROOT / "nexora" / "data" / "dataset.js"
SUMMARY = ROOT / "nexora" / "data" / "resumo.js"

START = date(2024, 1, 1)
END = date(2026, 11, 30)

# ---------------------------------------------------------------- dimensões
CHANNELS = [  # nome, peso inicial, peso final (o app ganha participação ao longo do tempo)
    ("E-commerce", 0.50, 0.40),
    ("App", 0.18, 0.33),
    ("Marketplace", 0.20, 0.17),
    ("Lojas físicas", 0.12, 0.10),
]

STATES = [  # UF, região, peso
    ("SP", "Sudeste", 30), ("RJ", "Sudeste", 11), ("MG", "Sudeste", 10), ("ES", "Sudeste", 2),
    ("PR", "Sul", 6.5), ("RS", "Sul", 6), ("SC", "Sul", 4.5),
    ("BA", "Nordeste", 5), ("PE", "Nordeste", 3.5), ("CE", "Nordeste", 3), ("RN", "Nordeste", 1.2),
    ("PB", "Nordeste", 1.1), ("MA", "Nordeste", 1.0), ("AL", "Nordeste", 0.8), ("SE", "Nordeste", 0.6),
    ("PI", "Nordeste", 0.6),
    ("DF", "Centro-Oeste", 3.2), ("GO", "Centro-Oeste", 2.8), ("MT", "Centro-Oeste", 1.4), ("MS", "Centro-Oeste", 1.1),
    ("PA", "Norte", 1.6), ("AM", "Norte", 1.4), ("TO", "Norte", 0.4), ("RO", "Norte", 0.4),
    ("AP", "Norte", 0.2), ("AC", "Norte", 0.2), ("RR", "Norte", 0.15),
]

# categoria, faixa de preço (R$), margem bruta média, peso de demanda, linhas de produto
CATEGORIES = [
    ("Notebooks", (3200, 14500), 0.18, 9, ["Arko Book", "Arko Book Pro", "Vector X", "Vector Slim", "Nimbus 14", "Nimbus 16"]),
    ("Smartphones", (1400, 9800), 0.16, 16, ["Pulse", "Pulse Max", "Pulse Lite", "Orbit", "Orbit Fold"]),
    ("Monitores", (900, 6200), 0.22, 7, ["Lumen 24", "Lumen 27", "Lumen 32 4K", "Lumen Curve 34", "Prism OLED"]),
    ("Áudio", (180, 3200), 0.34, 14, ["Echo Buds", "Echo Buds Pro", "Wave Headset", "Wave ANC", "Boom Speaker"]),
    ("Periféricos", (120, 1800), 0.38, 18, ["Glide Mouse", "Strike Teclado", "Strike TKL", "Pad XL", "Cam 4K", "Dock USB-C"]),
    ("Wearables", (450, 4200), 0.30, 8, ["Tempo Watch", "Tempo Watch Ultra", "Fit Band", "Ring Health"]),
    ("Smart Home", (150, 2600), 0.36, 10, ["Halo Lâmpada", "Halo Hub", "Sentinel Cam", "Sentinel Doorbell", "Air Sensor"]),
    ("Acessórios", (40, 600), 0.48, 18, ["Carregador GaN", "Cabo Braided", "Capa Armor", "Película Glass", "Power Bank", "Hub 7x1"]),
]
COLOR_VARIANTS = ["", " Black", " Silver", " Graphite", " Edição 2025", " Edição 2026"]
STORAGE_VARIANTS = [" 128GB", " 256GB", " 512GB", " 1TB"]
STORAGE_CATEGORIES = {"Notebooks", "Smartphones"}  # só estes têm variação de armazenamento
# prefixo de SKU único por categoria ("Smartphones" e "Smart Home" colidiam em "SMA")
SKU_CODES = {"Notebooks": "NTB", "Smartphones": "PHN", "Monitores": "MON", "Áudio": "AUD",
             "Periféricos": "PER", "Wearables": "WEA", "Smart Home": "HOM", "Acessórios": "ACS"}
EDITION_LAUNCH = {" Edição 2025": date(2024, 10, 1), " Edição 2026": date(2025, 10, 1)}

PAYMENTS = [("Cartão de crédito", 62), ("Pix", 27), ("Boleto", 5), ("Carteira digital", 6)]
STATUS = [("Entregue", 0.905), ("Cancelado", 0.055), ("Devolvido", 0.040)]

FIRST_NAMES = ["Ana", "Bruno", "Carla", "Diego", "Eduarda", "Felipe", "Gabriela", "Henrique", "Isabela", "João",
               "Karina", "Lucas", "Mariana", "Nicolas", "Olívia", "Pedro", "Rafaela", "Samuel", "Talita", "Vinícius",
               "Larissa", "Thiago", "Beatriz", "Gustavo", "Camila", "Rodrigo", "Juliana", "Matheus", "Letícia", "André"]
LAST_NAMES = ["Silva", "Santos", "Oliveira", "Souza", "Lima", "Pereira", "Costa", "Rodrigues", "Almeida", "Nascimento",
              "Carvalho", "Araújo", "Ribeiro", "Martins", "Rocha", "Barbosa", "Teixeira", "Moreira", "Cardoso", "Mendes"]


# ---------------------------------------------------------------- curvas de demanda
def seasonality(d: date) -> float:
    """Multiplicador diário: crescimento + sazonalidade anual + datas comerciais + dia da semana."""
    t = (d - START).days / 365.25
    growth = 1.0 * (1.31 ** t)                                   # ~31% a.a.
    month = {1: .82, 2: .80, 3: .92, 4: .93, 5: 1.05, 6: .97,
             7: 1.0, 8: 1.06, 9: .96, 10: 1.02, 11: 1.25, 12: 1.38}[d.month]
    weekday = [1.04, 1.06, 1.03, 1.0, .98, .88, .86][d.weekday()]
    # Black Friday (4ª sexta de novembro) e a semana ao redor
    bf = _black_friday(d.year)
    spike = 1.0
    delta = (d - bf).days
    if -3 <= delta <= 3:
        spike = 2.2 if delta == 0 else 1.6 if abs(delta) == 1 else 1.3
    if d.month == 12 and 10 <= d.day <= 23:                     # Natal
        spike *= 1.25
    return growth * month * weekday * spike


# ---------------------------------------------------------------- eventos de mercado
# Choques pontuais que dão "história" aos dados — sem eles tudo cresce igual e não há o que investigar.
CAT_NOTEBOOKS, CAT_WEARABLES, CH_MARKETPLACE = 0, 5, 2


def event_demand(d: date) -> float:
    """Greve dos Correios: entregas paradas por 3 semanas derrubam o volume de abril/2026."""
    return 0.62 if date(2026, 4, 6) <= d <= date(2026, 4, 30) else 1.0


def event_category_weights(d: date, base: list[float]) -> list[float]:
    w = base[:]
    if d >= date(2026, 6, 1):
        w[CAT_NOTEBOOKS] *= 0.45   # falta de chips no fornecedor: estoque de notebooks despenca
    if d >= date(2026, 3, 1):
        w[CAT_WEARABLES] *= 1.9    # lançamento do Tempo Watch 2 puxa a categoria
    return w


def event_channel_weights(d: date, w: list[float]) -> list[float]:
    if d >= date(2026, 2, 1):
        w[CH_MARKETPLACE] *= 0.6   # marketplace sobe a comissão; a empresa reduz anúncios lá
    return w


def _black_friday(year: int) -> date:
    d = date(year, 11, 1)
    fridays = [d + timedelta(days=i) for i in range(30) if (d + timedelta(days=i)).weekday() == 4]
    return fridays[3]


HOUR_WEIGHTS = [0.6, 0.35, 0.2, 0.15, 0.15, 0.25, 0.6, 1.2, 2.0, 2.8, 3.3, 3.6,
                4.2, 4.0, 3.5, 3.4, 3.4, 3.6, 4.0, 4.8, 5.6, 5.9, 4.6, 2.2]


# ---------------------------------------------------------------- geração
def build_products(rng: random.Random):
    products = []
    pid = 1
    for cat_idx, (cat, (lo, hi), margin, _w, lines) in enumerate(CATEGORIES):
        variants = STORAGE_VARIANTS if cat in STORAGE_CATEGORIES else COLOR_VARIANTS
        for line in lines:
            n_var = rng.randint(2, 4)
            for variant in rng.sample(variants, n_var):
                price = round(math.exp(rng.uniform(math.log(lo), math.log(hi))) / 10) * 10 - 0.1
                m = max(0.06, min(0.65, rng.gauss(margin, 0.05)))
                launch = START + timedelta(days=rng.randint(-400, 700))
                if variant in EDITION_LAUNCH:  # uma "Edição 2026" não pode ser vendida em 2024
                    launch = max(launch, EDITION_LAUNCH[variant])
                products.append({
                    "id_produto": pid, "sku": f"NX-{SKU_CODES[cat]}-{pid:04d}",
                    "nome": f"{line}{variant}".strip(), "categoria": cat, "cat_idx": cat_idx,
                    "preco": round(price, 2), "custo": round(price * (1 - m), 2),
                    # popularidade com cauda longa: poucos produtos campeões
                    "pop": rng.lognormvariate(0, 0.75),
                    "lancamento": launch,
                })
                pid += 1
    # toda categoria precisa de ao menos um produto à venda desde o 1º dia da série
    for cat_idx in range(len(CATEGORIES)):
        first = min((p for p in products if p["cat_idx"] == cat_idx
                     and not any(p["nome"].endswith(v) for v in EDITION_LAUNCH)),
                    key=lambda p: p["lancamento"])
        first["lancamento"] = min(first["lancamento"], START)
    return products


def build_customers(rng: random.Random, n: int):
    state_w = [s[2] for s in STATES]
    customers = []
    for cid in range(1, n + 1):
        st = rng.choices(range(len(STATES)), weights=state_w)[0]
        age = max(18, min(75, int(rng.gauss(36, 11))))
        customers.append({
            "id_cliente": cid,
            "nome": f"{rng.choice(FIRST_NAMES)} {rng.choice(LAST_NAMES)}",
            "uf": STATES[st][0], "regiao": STATES[st][1], "st_idx": st,
            "idade": age,
            "segmento": rng.choices(["Consumidor", "Profissional", "Empresa"], weights=[78, 16, 6])[0],
            "fidelidade": rng.paretovariate(1.3),   # propensão a recomprar
        })
    return customers


def generate(seed: int):
    rng = random.Random(seed)
    products = build_products(rng)
    customers = build_customers(rng, 38000)
    cat_w = [c[3] for c in CATEGORIES]
    by_cat = {i: [p for p in products if p["cat_idx"] == i] for i in range(len(CATEGORIES))}

    days = (END - START).days + 1
    base_orders = 38  # pedidos/dia em jan/2024 antes dos multiplicadores
    seen_customers: list[dict] = []
    first_order: dict[int, int] = {}
    loyalty_pool: list[float] = []
    unseen = customers[:]
    rng.shuffle(unseen)

    orders, items = [], []
    oid = 1
    for di in range(days):
        d = START + timedelta(days=di)
        frac = di / days
        ch_w = event_channel_weights(d, [a + (b - a) * frac for _, a, b in CHANNELS])
        day_cat_w = event_category_weights(d, cat_w)
        n = max(0, int(rng.gauss(base_orders * seasonality(d) * event_demand(d), 4)))
        for _ in range(n):
            # 1) cliente: novo ou recorrente (recorrência cresce com a base)
            repeat_p = min(0.58, 0.12 + len(seen_customers) / 40000)
            if seen_customers and (rng.random() < repeat_p or not unseen):
                # cumulativo incremental: O(log n) em vez de recalcular pesos a cada pedido
                cust = seen_customers[bisect(loyalty_pool, rng.random() * loyalty_pool[-1])]
            else:
                cust = unseen.pop()
                seen_customers.append(cust)
                loyalty_pool.append((loyalty_pool[-1] if loyalty_pool else 0) + cust["fidelidade"])
            is_new = cust["id_cliente"] not in first_order
            if is_new:
                first_order[cust["id_cliente"]] = oid

            ch = rng.choices(range(len(CHANNELS)), weights=ch_w)[0]
            hour = rng.choices(range(24), weights=HOUR_WEIGHTS)[0]
            if ch == 3:  # loja física: horário comercial
                hour = rng.randint(10, 21)
            pay = rng.choices([p[0] for p in PAYMENTS], weights=[p[1] for p in PAYMENTS])[0]
            r = rng.random()
            status = 0 if r < STATUS[0][1] else (1 if r < STATUS[0][1] + STATUS[1][1] else 2)
            # Black Friday: descontos maiores
            bf = abs((d - _black_friday(d.year)).days) <= 3
            discount = rng.choice([0, 0, 0, 0.05, 0.1]) if not bf else rng.choice([0.1, 0.15, 0.2, 0.25])

            n_items = rng.choices([1, 2, 3, 4], weights=[62, 25, 9, 4])[0]
            total = 0.0
            for _ in range(n_items):
                cat = rng.choices(range(len(CATEGORIES)), weights=day_cat_w)[0]
                pool = [p for p in by_cat[cat] if p["lancamento"] <= d]  # nunca vende antes do lançamento
                prod = rng.choices(pool, weights=[p["pop"] for p in pool])[0]
                qty = 1 if prod["preco"] > 400 else rng.choices([1, 2, 3], weights=[80, 15, 5])[0]
                revenue = round(prod["preco"] * qty * (1 - discount), 2)
                cost = round(prod["custo"] * qty, 2)
                total += revenue
                items.append({
                    "id_pedido": oid, "id_produto": prod["id_produto"], "quantidade": qty,
                    "preco_unitario": prod["preco"], "desconto_pct": discount,
                    "receita": revenue, "custo": cost,
                    # campos auxiliares para o dashboard (não vão para o CSV de itens)
                    "_day": di, "_hour": hour, "_cust": cust["id_cliente"], "_ch": ch,
                    "_st": cust["st_idx"], "_status": status, "_new": 1 if is_new else 0, "_cat": cat,
                })
            frete = 0.0 if total > 299 or ch == 3 else round(rng.uniform(14.9, 39.9), 2)
            orders.append({
                "id_pedido": oid, "data": d.isoformat(), "hora": hour, "id_cliente": cust["id_cliente"],
                "canal": CHANNELS[ch][0], "uf": cust["uf"], "regiao": cust["regiao"],
                "pagamento": pay, "status": STATUS[status][0], "itens": n_items,
                "valor_bruto": round(total, 2), "frete": frete, "cliente_novo": int(is_new),
            })
            oid += 1

    # metas mensais: definidas no "início do ano" pela diretoria (crescimento planejado + ruído)
    monthly = {}
    for it in items:
        if it["_status"] == 0:
            d = START + timedelta(days=it["_day"])
            key = (d.year, d.month)
            monthly[key] = monthly.get(key, 0) + it["receita"]
    metas = []
    for (y, m), real in sorted(monthly.items()):
        # a meta é fixada ANTES do mês: mesmo mês do ano anterior + crescimento planejado (22–30%).
        # 2024 não tem histórico: usa o realizado com ruído. Assim choques (greve, falta de estoque) aparecem como meta perdida.
        prev = monthly.get((y - 1, m))
        target = prev * rng.uniform(1.22, 1.30) if prev else real * rng.uniform(0.93, 1.09)
        metas.append({"ano": y, "mes": m, "meta_receita": round(target, -3)})
    # meta do mês ainda em aberto (dez/2026): permite projetar o fechamento do ano no painel
    metas.append({"ano": END.year, "mes": 12, "meta_receita": round(monthly[(END.year - 1, 12)] * rng.uniform(1.22, 1.30), -3)})

    return products, customers, orders, items, metas


# ---------------------------------------------------------------- saída
def write_csv(path: Path, rows: list[dict], fields: list[str]):
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields, extrasaction="ignore", delimiter=";")
        w.writeheader()
        w.writerows(rows)


def write_summary(orders, items, customers):
    """Resumo pequeno (poucos KB) para a landing page, que não carrega o dataset inteiro.
    A receita usa os mesmos valores arredondados por item do dataset.js, para bater com o painel."""
    y, m = (END.year - 1, END.month + 1) if END.month < 12 else (END.year, 1)
    d12 = (date(y, m, 1) - START).days                     # início dos últimos 12 meses (igual ao painel)
    d12_prev = (date(y - 1, m, 1) - START).days
    d_end_prev = (date(END.year - 1, END.month, END.day) - START).days
    rev12 = rev12_prev = 0
    by_region = {}
    for it in items:
        if it["_status"] != 0:
            continue
        r = round(it["receita"])
        if it["_day"] >= d12:
            rev12 += r
            reg = STATES[it["_st"]][1]
            by_region[reg] = by_region.get(reg, 0) + r
        elif d12_prev <= it["_day"] <= d_end_prev:
            rev12_prev += r
    summary = {
        "inicio": START.isoformat(), "fim": END.isoformat(),
        "pedidos": len(orders), "itens": len(items),
        "clientes": len({o["id_cliente"] for o in orders}),
        "ufs": len(STATES), "categorias": len(CATEGORIES), "canais": len(CHANNELS),
        "receita12m": rev12, "crescimento12m": round(rev12 / rev12_prev - 1, 4) if rev12_prev else None,
        "receitaPorRegiao": dict(sorted(by_region.items(), key=lambda kv: -kv[1])),
        "datasetMB": round(WEB_DATA.stat().st_size / 1e6, 1),
    }
    SUMMARY.write_text("/* Gerado por data/generate_data.py — números da landing page. */\n"
                       "window.FLUXO_RESUMO=" + json.dumps(summary, ensure_ascii=False, separators=(",", ":")) + ";\n",
                       encoding="utf-8")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args()

    products, customers, orders, items, metas = generate(args.seed)
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    WEB_DATA.parent.mkdir(parents=True, exist_ok=True)

    for p in products:
        p["lancamento"] = p["lancamento"].isoformat()
    write_csv(RAW_DIR / "produtos.csv", products, ["id_produto", "sku", "nome", "categoria", "preco", "custo", "lancamento"])
    write_csv(RAW_DIR / "clientes.csv", customers, ["id_cliente", "nome", "uf", "regiao", "idade", "segmento"])
    write_csv(RAW_DIR / "pedidos.csv", orders, list(orders[0].keys()))
    write_csv(RAW_DIR / "itens_pedido.csv", items,
              ["id_pedido", "id_produto", "quantidade", "preco_unitario", "desconto_pct", "receita", "custo"])
    write_csv(RAW_DIR / "metas.csv", metas, ["ano", "mes", "meta_receita"])

    # dataset compacto (colunar) para o front-end — carregado via <script>, funciona em file://
    dataset = {
        "meta": {"empresa": "Cliente demonstração (Fluxo)", "inicio": START.isoformat(), "fim": END.isoformat(), "seed": args.seed,
                 "gerado_em": datetime.now().isoformat(timespec="minutes")},
        "dim": {
            "canais": [c[0] for c in CHANNELS],
            "ufs": [s[0] for s in STATES],
            "regioes": [s[1] for s in STATES],
            "categorias": [c[0] for c in CATEGORIES],
            "status": [s[0] for s in STATUS],
            "produtos": [[p["nome"], p["cat_idx"], p["sku"]] for p in products],
        },
        "metas": [[m["ano"], m["mes"], m["meta_receita"]] for m in metas],
        # colunas dos itens
        "cols": ["pedido", "dia", "hora", "cliente", "canal", "uf", "status", "novo", "cat", "produto", "qtd", "receita", "custo"],
        "rows": [[it["id_pedido"], it["_day"], it["_hour"], it["_cust"], it["_ch"], it["_st"], it["_status"],
                  it["_new"], it["_cat"], it["id_produto"] - 1, it["quantidade"],
                  round(it["receita"]), round(it["custo"])] for it in items],
    }
    WEB_DATA.write_text("window.FLUXO_DATA=" + json.dumps(dataset, ensure_ascii=False, separators=(",", ":")) + ";",
                        encoding="utf-8")
    write_summary(orders, items, customers)

    print(f"produtos: {len(products):>7,}")
    print(f"clientes: {len(customers):>7,} (ativos: {len({o['id_cliente'] for o in orders}):,})")
    print(f"pedidos:  {len(orders):>7,}")
    print(f"itens:    {len(items):>7,}")
    print(f"metas:    {len(metas):>7,}")
    print(f"dataset.js: {WEB_DATA.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
