import { useState } from "react";
import {
  Box,
  AppBar,
  Toolbar,
  Typography,
  Button,
  Tabs,
  Tab,
  Paper,
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
  TableContainer,
  IconButton,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  MenuItem,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  Chip,
  Tooltip,
  CircularProgress,
  Alert,
} from "@mui/material";
import BoltIcon from "@mui/icons-material/Bolt";
import AddIcon from "@mui/icons-material/Add";
import EditIcon from "@mui/icons-material/Edit";
import DeleteIcon from "@mui/icons-material/Delete";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import type { CostConfigEntry } from "../types/costConfig";
import { useRates } from "../hooks/useRates";

// ── Cost field definitions ────────────────────────────────────────────────────
// Each entry maps directly to a subcost key used by the calculator Lambda.
// Unit is fixed per field and cannot be edited by the user.

interface CostField {
  key: string;
  label: string;
  unit: string;
}

const COST_FIELDS: Record<
  CostConfigEntry["category"],
  Record<CostConfigEntry["subcategory"], CostField[]>
> = {
  electricity: {
    supplier: [
      { key: "elec_sup_day",             label: "Afname dagtarief",                       unit: "€/kWh" },
      { key: "elec_sup_night",           label: "Afname nachttarief",                     unit: "€/kWh" },
      { key: "elec_sup_green",           label: "Bijdrage groene stroom",                 unit: "€/kWh" },
      { key: "elec_sup_fixed",           label: "Vaste abonnementskost",                  unit: "€/jaar" },
      { key: "elec_sup_injection_day",   label: "Injectietarief dag",                     unit: "€/kWh" },
      { key: "elec_sup_injection_night", label: "Injectietarief nacht",                   unit: "€/kWh" },
    ],
    fluvius: [
      { key: "elec_flu_dist",            label: "Distributienettarief (variabel)",        unit: "€/kWh" },
      { key: "elec_flu_dist_fix",        label: "Distributienettarief (vast)",            unit: "€/jaar" },
      { key: "elec_flu_trans",           label: "Transmissienettarief",                   unit: "€/kWh" },
      { key: "elec_flu_cap",             label: "Capaciteitstarief",                      unit: "€/kW/jaar" },
    ],
    government: [
      { key: "elec_gov_contribution",    label: "Energiebijdrage",                        unit: "€/jaar" },
      { key: "elec_gov_vat",             label: "BTW 21%",                                unit: "%" },
    ],
  },
  gas: {
    supplier: [
      { key: "gas_sup_usage",            label: "Gas verbruikstarief",                    unit: "€/m³" },
      { key: "gas_sup_fixed",            label: "Gas vaste abonnementskost",              unit: "€/jaar" },
    ],
    fluvius: [
      { key: "gas_flu_dist",             label: "Gas distributienettarief (variabel)",    unit: "€/m³" },
      { key: "gas_flu_dist_fix",         label: "Gas distributienettarief (vast)",        unit: "€/jaar" },
      { key: "gas_flu_trans",            label: "Gas transmissienettarief",               unit: "€/m³" },
    ],
    government: [
      { key: "gas_gov_contribution",     label: "Gas energiebijdrage",                    unit: "€/jaar" },
      { key: "gas_gov_vat",              label: "BTW 21%",                                unit: "%" },
    ],
  },
};

function findField(
  category: CostConfigEntry["category"],
  subcategory: CostConfigEntry["subcategory"],
  key: string,
): CostField | undefined {
  return COST_FIELDS[category][subcategory].find((f) => f.key === key);
}

// ── Static lookups ────────────────────────────────────────────────────────────

const SUBCATEGORY_LABELS: Record<CostConfigEntry["subcategory"], string> = {
  supplier: "Leverancier",
  fluvius: "Fluvius",
  government: "Overheid",
};

const SUBCATEGORY_COLORS: Record<
  CostConfigEntry["subcategory"],
  "primary" | "secondary" | "success"
> = {
  supplier: "primary",
  fluvius: "secondary",
  government: "success",
};

const SUBCATEGORIES: CostConfigEntry["subcategory"][] = [
  "supplier",
  "fluvius",
  "government",
];

const DEFAULT_ENTRY: Omit<CostConfigEntry, "id"> = {
  category: "electricity",
  subcategory: "supplier",
  key: "",
  description: "",
  rate: null,
  unit: null,
  validFrom: new Date().toISOString().slice(0, 10),
  validTo: null,
};

// ── Component ─────────────────────────────────────────────────────────────────

interface Props {
  onBack: () => void;
}

export default function CostConfigPage({ onBack }: Props) {
  const { entries, loading, error, upsertEntry, deleteEntry } = useRates();

  const [activeTab, setActiveTab] = useState<0 | 1>(0);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<CostConfigEntry | null>(null);
  const [form, setForm] = useState<Omit<CostConfigEntry, "id">>(DEFAULT_ENTRY);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const activeCategory: CostConfigEntry["category"] =
    activeTab === 0 ? "electricity" : "gas";

  // Available description options for the currently selected category + subcategory
  const fieldOptions = COST_FIELDS[form.category][form.subcategory];

  const openAddDialog = (subcategory: CostConfigEntry["subcategory"]) => {
    setEditingEntry(null);
    setForm({ ...DEFAULT_ENTRY, category: activeCategory, subcategory });
    setDialogOpen(true);
  };

  const openEditDialog = (entry: CostConfigEntry) => {
    setEditingEntry(entry);
    setForm({
      category:    entry.category,
      subcategory: entry.subcategory,
      key:         entry.key,
      description: entry.description,
      rate:        entry.rate,
      unit:        entry.unit,
      validFrom:   entry.validFrom,
      validTo:     entry.validTo,
    });
    setDialogOpen(true);
  };

  const handleSubcategoryChange = (sub: CostConfigEntry["subcategory"]) => {
    // Reset field selection when the category changes
    setForm((prev) => ({ ...prev, subcategory: sub, key: "", description: "", unit: null }));
  };

  const handleFieldSelect = (key: string) => {
    const field = findField(form.category, form.subcategory, key);
    if (field) {
      setForm((prev) => ({ ...prev, key: field.key, description: field.label, unit: field.unit }));
    }
  };

  const handleSave = async () => {
    if (!form.key || !form.validFrom) return;
    setSaving(true);
    try {
      await upsertEntry(form, editingEntry?.id);
      setDialogOpen(false);
    } catch (err) {
      console.error("Failed to save rate:", err);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    setDeleting(true);
    try {
      await deleteEntry(id);
      setDeleteId(null);
    } catch (err) {
      console.error("Failed to delete rate:", err);
    } finally {
      setDeleting(false);
    }
  };

  const filteredByCategory = entries.filter((e) => e.category === activeCategory);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", minHeight: "100vh" }}>
      <AppBar position="static" elevation={1}>
        <Toolbar>
          <BoltIcon sx={{ mr: 1 }} />
          <Typography variant="h6" sx={{ flexGrow: 1 }}>
            Energy Dashboard
          </Typography>
          <Button color="inherit" startIcon={<ArrowBackIcon />} onClick={onBack}>
            Terug
          </Button>
        </Toolbar>
      </AppBar>

      <Box sx={{ px: 3, pt: 3, pb: 1 }}>
        <Typography variant="h5" fontWeight={600} gutterBottom>
          Kostenconfiguratie
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Beheer de tarieven en kosten per leverancier, Fluvius en overheid voor
          elektriciteit en gas.
        </Typography>
        {error && (
          <Alert severity="error" sx={{ mb: 2 }}>
            Kon tarieven niet laden: {error.message}
          </Alert>
        )}
        <Tabs
          value={activeTab}
          onChange={(_, v) => setActiveTab(v)}
          sx={{ borderBottom: 1, borderColor: "divider" }}
        >
          <Tab label="Elektriciteit" />
          <Tab label="Gas" />
        </Tabs>
      </Box>

      {loading ? (
        <Box sx={{ display: "flex", justifyContent: "center", pt: 6 }}>
          <CircularProgress />
        </Box>
      ) : (
        <Box sx={{ px: 3, py: 2, display: "flex", flexDirection: "column", gap: 2 }}>
          {SUBCATEGORIES.map((sub) => {
            const rows = filteredByCategory.filter((e) => e.subcategory === sub);
            return (
              <Accordion key={sub} defaultExpanded>
                <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                    <Chip
                      label={SUBCATEGORY_LABELS[sub]}
                      color={SUBCATEGORY_COLORS[sub]}
                      size="small"
                    />
                    <Typography variant="subtitle1" fontWeight={600}>
                      {SUBCATEGORY_LABELS[sub]}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      ({rows.length} {rows.length === 1 ? "tarief" : "tarieven"})
                    </Typography>
                  </Box>
                </AccordionSummary>
                <AccordionDetails sx={{ pt: 0 }}>
                  <TableContainer component={Paper} variant="outlined">
                    <Table size="small">
                      <TableHead>
                        <TableRow>
                          <TableCell>Omschrijving</TableCell>
                          <TableCell>Sleutel</TableCell>
                          <TableCell align="right">Tarief</TableCell>
                          <TableCell>Eenheid</TableCell>
                          <TableCell>Geldig van</TableCell>
                          <TableCell>Geldig tot</TableCell>
                          <TableCell align="center">Acties</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {rows.length === 0 ? (
                          <TableRow>
                            <TableCell
                              colSpan={7}
                              align="center"
                              sx={{ color: "text.secondary", py: 2 }}
                            >
                              Geen tarieven geconfigureerd
                            </TableCell>
                          </TableRow>
                        ) : (
                          rows.map((entry) => (
                            <TableRow key={entry.id} hover>
                              <TableCell>{entry.description}</TableCell>
                              <TableCell>
                                <Typography
                                  variant="body2"
                                  sx={{ fontFamily: "monospace", color: "text.secondary" }}
                                >
                                  {entry.key || "—"}
                                </Typography>
                              </TableCell>
                              <TableCell align="right">
                                {entry.rate != null
                                  ? entry.rate.toLocaleString("nl-BE", {
                                      minimumFractionDigits: 4,
                                      maximumFractionDigits: 6,
                                    })
                                  : "—"}
                              </TableCell>
                              <TableCell>{entry.unit || "—"}</TableCell>
                              <TableCell>{entry.validFrom}</TableCell>
                              <TableCell>
                                {entry.validTo ?? (
                                  <Chip label="open" size="small" variant="outlined" />
                                )}
                              </TableCell>
                              <TableCell align="center">
                                <Tooltip title="Bewerken">
                                  <IconButton size="small" onClick={() => openEditDialog(entry)}>
                                    <EditIcon fontSize="small" />
                                  </IconButton>
                                </Tooltip>
                                <Tooltip title="Verwijderen">
                                  <IconButton
                                    size="small"
                                    color="error"
                                    onClick={() => setDeleteId(entry.id)}
                                  >
                                    <DeleteIcon fontSize="small" />
                                  </IconButton>
                                </Tooltip>
                              </TableCell>
                            </TableRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  </TableContainer>
                  <Box sx={{ mt: 1 }}>
                    <Button
                      size="small"
                      startIcon={<AddIcon />}
                      onClick={() => openAddDialog(sub)}
                      variant="outlined"
                    >
                      Tarief toevoegen
                    </Button>
                  </Box>
                </AccordionDetails>
              </Accordion>
            );
          })}
        </Box>
      )}

      {/* Add / Edit dialog */}
      <Dialog
        open={dialogOpen}
        onClose={() => !saving && setDialogOpen(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>
          {editingEntry ? "Tarief bewerken" : "Tarief toevoegen"}
        </DialogTitle>
        <DialogContent sx={{ display: "flex", flexDirection: "column", gap: 2, pt: 2 }}>

          {/* 1 — Categorie (supplier / fluvius / government) */}
          <TextField
            select
            label="Categorie"
            value={form.subcategory}
            onChange={(e) =>
              handleSubcategoryChange(e.target.value as CostConfigEntry["subcategory"])
            }
            fullWidth
          >
            {SUBCATEGORIES.map((s) => (
              <MenuItem key={s} value={s}>
                {SUBCATEGORY_LABELS[s]}
              </MenuItem>
            ))}
          </TextField>

          {/* 2 — Omschrijving (dropdown, options depend on category + subcategory) */}
          <TextField
            select
            label="Omschrijving"
            value={form.key}
            onChange={(e) => handleFieldSelect(e.target.value)}
            fullWidth
            required
          >
            {fieldOptions.map((f) => (
              <MenuItem key={f.key} value={f.key}>
                {f.label}
              </MenuItem>
            ))}
          </TextField>

          {/* 3 — Sleutel (read-only, auto-filled) */}
          <TextField
            label="Sleutel"
            value={form.key}
            fullWidth
            disabled
            inputProps={{ style: { fontFamily: "monospace" } }}
            helperText="Automatisch ingevuld op basis van omschrijving"
          />

          {/* 4 — Tarief + Eenheid */}
          <Box sx={{ display: "flex", gap: 2 }}>
            <TextField
              label="Tarief"
              type="number"
              value={form.rate ?? ""}
              onChange={(e) =>
                setForm({
                  ...form,
                  rate: e.target.value === "" ? null : Number(e.target.value),
                })
              }
              fullWidth
              inputProps={{ step: "0.000001" }}
            />
            <TextField
              label="Eenheid"
              value={form.unit ?? ""}
              fullWidth
              disabled
              helperText="Automatisch ingevuld"
            />
          </Box>

          {/* 5 — Geldig van / Geldig tot */}
          <Box sx={{ display: "flex", gap: 2 }}>
            <TextField
              label="Geldig van"
              type="date"
              value={form.validFrom}
              onChange={(e) => setForm({ ...form, validFrom: e.target.value })}
              required
              fullWidth
              InputLabelProps={{ shrink: true }}
            />
            <TextField
              label="Geldig tot"
              type="date"
              value={form.validTo ?? ""}
              onChange={(e) =>
                setForm({ ...form, validTo: e.target.value || null })
              }
              fullWidth
              InputLabelProps={{ shrink: true }}
              helperText="Leeg = geen einddatum"
            />
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialogOpen(false)} disabled={saving}>
            Annuleren
          </Button>
          <Button
            variant="contained"
            onClick={handleSave}
            disabled={!form.key || !form.validFrom || saving}
            startIcon={saving ? <CircularProgress size={16} color="inherit" /> : undefined}
          >
            Opslaan
          </Button>
        </DialogActions>
      </Dialog>

      {/* Delete confirmation dialog */}
      <Dialog
        open={deleteId !== null}
        onClose={() => !deleting && setDeleteId(null)}
      >
        <DialogTitle>Tarief verwijderen?</DialogTitle>
        <DialogContent>
          <Typography>
            Weet u zeker dat u dit tarief wilt verwijderen? Deze actie kan niet
            ongedaan worden gemaakt.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteId(null)} disabled={deleting}>
            Annuleren
          </Button>
          <Button
            variant="contained"
            color="error"
            onClick={() => deleteId && handleDelete(deleteId)}
            disabled={deleting}
            startIcon={deleting ? <CircularProgress size={16} color="inherit" /> : undefined}
          >
            Verwijderen
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
