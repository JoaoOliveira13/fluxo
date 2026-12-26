"""
Valida a base gerada em data/raw/ (integridade + regras de negócio) e imprime os
KPIs dos últimos 12 meses calculados direto dos CSVs, para conferir com o painel.

Uso:  python data/validate_data.py      (sai com código 1 se alguma checagem falhar)
"""
import csv
from collections import defaultdict
from pathlib import Path

RAW = Path(__file__).resolve().parent / "raw"
STORAGE = (" 128GB", " 256GB", " 512GB", " 1TB")


def load(name):
    with (RAW / f"{name}.csv").open(encoding="utf-8") as f:
        return list(csv.DictReader(f, delimiter=";"))


clientes, produtos, pedidos, itens, metas = (load(n) for n in ("clientes", "produtos", "pedidos", "itens_pedido", "metas"))
prod = {p["id_produto"]: p for p in produtos}
ped = {p["id_pedido"]: p for p in pedidos}
cli_ids = {c["id_cliente"] for c in clientes}
falhas = []


def check(nome, ok, detalhe=""):
    print(f"  [{'OK ' if ok else 'ERRO'}] {nome}{'' if ok else ' -> ' + str(detalhe)}")
    if not ok:
        falhas.append(nome)


print("Integridade")
check("itens -> pedidos (FK)", all(i["id_pedido"] in ped for i in itens))
check("itens -> produtos (FK)", all(i["id_produto"] in prod for i in itens))
check("pedidos -> clientes (FK)", all(p["id_cliente"] in cli_ids for p in pedidos))
check("chaves únicas", len(ped) == len(pedidos) and len(prod) == len(produtos))

soma = defaultdict(float)
for i in itens:
    soma[i["id_pedido"]] += float(i["receita"])
dif = [k for k, p in ped.items() if abs(soma[k] - float(p["valor_bruto"])) > 0.05]
check("valor_bruto = soma dos itens", not dif, f"{len(dif)} pedidos")
qtd_itens = defaultdict(int)
for i in itens:
    qtd_itens[i["id_pedido"]] += 1
check("coluna 'itens' = nº de linhas em itens_pedido", all(int(p["itens"]) == qtd_itens[k] for k, p in ped.items()))

print("Regras de negócio")
antes = [i for i in itens if ped[i["id_pedido"]]["data"] < prod[i["id_produto"]]["lancamento"]
         and ped[i["id_pedido"]]["data"] >= "2024-01-01" and prod[i["id_produto"]]["lancamento"] > "2024-01-01"]
check("nenhuma venda antes do lançamento", not antes, f"{len(antes)} itens")
ruins = [p["nome"] for p in produtos if p["nome"].endswith(STORAGE) and p["categoria"] not in ("Notebooks", "Smartphones")]
check("armazenamento só em notebooks/smartphones", not ruins, ruins[:3])
prefixos = defaultdict(set)
for p in produtos:
    prefixos[p["sku"].split("-")[1]].add(p["categoria"])
check("cada prefixo de SKU pertence a uma só categoria", all(len(c) == 1 for c in prefixos.values()),
      {k: v for k, v in prefixos.items() if len(v) > 1})
check("lojas físicas só em horário comercial",
      all(10 <= int(p["hora"]) <= 21 for p in pedidos if p["canal"] == "Lojas físicas"))
check("status válidos", {p["status"] for p in pedidos} <= {"Entregue", "Cancelado", "Devolvido"})
primeira = defaultdict(list)
for p in sorted(pedidos, key=lambda p: int(p["id_pedido"])):
    primeira[p["id_cliente"]].append(p)
check("cliente_novo = 1ª compra de cada cliente",
      all(ps[0]["cliente_novo"] == "1" and all(x["cliente_novo"] == "0" for x in ps[1:]) for ps in primeira.values()))
meses_meta = {f"{m['ano']}-{int(m['mes']):02d}" for m in metas}
check("todo mês com vendas tem meta", {p["data"][:7] for p in pedidos} <= meses_meta)

# KPIs (mesmas regras do store.js): últimos 12 meses = dez/2025 a nov/2026
ini, fim = "2025-12-01", "2026-11-30"
no_periodo = {k: p for k, p in ped.items() if ini <= p["data"] <= fim}
entregues = {k for k, p in no_periodo.items() if p["status"] == "Entregue"}
rec = sum(float(i["receita"]) for i in itens if i["id_pedido"] in entregues)
cus = sum(float(i["custo"]) for i in itens if i["id_pedido"] in entregues)
perdas = sum(p["status"] != "Entregue" for p in no_periodo.values())
print(f"\nKPIs dos últimos 12 meses ({ini} a {fim})")
print(f"  Receita líquida   R$ {rec:,.2f}")
print(f"  Pedidos           {len(no_periodo):,}  (entregues: {len(entregues):,})")
print(f"  Ticket médio      R$ {rec / len(entregues):,.2f}")
print(f"  Margem bruta      {100 * (rec - cus) / rec:.1f}%")
print(f"  Cancel.+devol.    {100 * perdas / len(no_periodo):.1f}%")
print(f"  Clientes novos    {sum(p['cliente_novo'] == '1' for p in no_periodo.values()):,}")

print(f"\n{'Tudo certo.' if not falhas else f'{len(falhas)} checagem(ns) falharam.'}")
raise SystemExit(1 if falhas else 0)
