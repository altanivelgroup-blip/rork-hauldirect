// Translate stable job-status codes rather than changing any backend values.
export function localizedScheduleStatus(status: string): string {
  switch (status) {
    case "picked_up": return "Recogido";
    case "in_transit": return "En tránsito";
    case "delivered": return "Entregado";
    case "cancelled": return "Cancelado";
    default: return "Confirmado";
  }
}
