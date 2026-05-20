import { useState } from "react";
import { Box, Container, AppBar, Toolbar, Typography, Button } from "@mui/material";
import BoltIcon from "@mui/icons-material/Bolt";
import SettingsIcon from "@mui/icons-material/Settings";
import { useYearlyRecords } from "../hooks/useEnergyData";
import OverviewTable from "./OverviewTable";
import SolarTable from "./SolarTable";
import ElecTable from "./ElecTable";
import GasTable from "./GasTable";
import CostConfigPage from "./CostConfigPage";

type Page = "dashboard" | "costConfig";

export default function Dashboard() {
  const [page, setPage] = useState<Page>("dashboard");
  const { data: yearRecords, loading } = useYearlyRecords();

  if (page === "costConfig") {
    return <CostConfigPage onBack={() => setPage("dashboard")} />;
  }

  return (
    <Box sx={{ display: "flex", flexDirection: "column", minHeight: "100vh" }}>
      <AppBar position="static" elevation={1}>
        <Toolbar>
          <BoltIcon sx={{ mr: 1 }} />
          <Typography variant="h6" sx={{ flexGrow: 1 }}>
            Energy Dashboard
          </Typography>
          <Button
            color="inherit"
            startIcon={<SettingsIcon />}
            onClick={() => setPage("costConfig")}
            sx={{ mr: 1 }}
          >
            Kostenconfiguratie
          </Button>
        </Toolbar>
      </AppBar>

      <Container maxWidth={false} sx={{ py: 3, px: 2, display: "flex", flexDirection: "column", gap: 4 }}>
        <OverviewTable records={yearRecords} loading={loading} />
        <SolarTable   yearRecords={yearRecords} loading={loading} />
        <ElecTable    yearRecords={yearRecords} loading={loading} />
        <GasTable     yearRecords={yearRecords} loading={loading} />
      </Container>
    </Box>
  );
}
