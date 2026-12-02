from pydantic import BaseModel


class Bucket(BaseModel):
    start: str  # date de début de la période (AAAA-MM-JJ)
    total: int
    by_type: dict[str, int]


class HeatDay(BaseModel):
    date: str
    total: int


class YearTotal(BaseModel):
    year: int
    total: int


class Trend(BaseModel):
    current: int  # actions sur la plage choisie
    previous: int  # actions sur la plage de même durée juste avant
    change: int  # évolution en pourcentage


class Recent(BaseModel):
    type: str
    label: str
    when: str  # date et heure locales, ISO 8601


class DashboardRead(BaseModel):
    range: str  # 7d, 30d, 3m, 6m ou 1y
    year: int
    years: list[YearTotal]
    series: list[Bucket]  # barres du graphique, selon la plage
    trends: dict[str, Trend]  # par type, plus « all »
    last_activity: str | None  # date de la dernière action, ISO 8601
    totals: dict[str, int]  # depuis le début, par type, plus « all »
    year_totals: dict[str, int]  # pour l'année choisie
    days: list[Bucket]  # 30 derniers jours
    weeks: list[Bucket]  # 12 dernières semaines
    months: list[Bucket]  # les 12 mois de l'année choisie
    heatmap: list[HeatDay]  # chaque jour de l'année choisie
    streak: int  # jours consécutifs d'activité, jusqu'à aujourd'hui
    active_days: int  # jours avec activité dans l'année choisie
    best_day: HeatDay | None
    recent: list[Recent]
