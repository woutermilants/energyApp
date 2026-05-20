import { useState } from "react";
import { signIn, confirmSignIn } from "aws-amplify/auth";
import {
  Box,
  Button,
  Container,
  TextField,
  Typography,
  Alert,
  CircularProgress,
  Paper,
} from "@mui/material";
import BoltIcon from "@mui/icons-material/Bolt";

interface LoginPageProps {
  onSignedIn: () => void;
}

type Step = "credentials" | "new-password";

export default function LoginPage({ onSignedIn }: LoginPageProps) {
  const [step,        setStep]        = useState<Step>("credentials");
  const [email,       setEmail]       = useState("");
  const [password,    setPassword]    = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [error,       setError]       = useState<string | null>(null);
  const [loading,     setLoading]     = useState(false);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const { isSignedIn, nextStep } = await signIn({ username: email, password });
      if (isSignedIn) {
        onSignedIn();
      } else if (nextStep.signInStep === "CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED") {
        setStep("new-password");
      } else {
        setError(`Onverwachte stap: ${nextStep.signInStep}`);
      }
    } catch (err: any) {
      setError(err?.message ?? "Aanmelden mislukt. Probeer opnieuw.");
    } finally {
      setLoading(false);
    }
  };

  const handleNewPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const { isSignedIn } = await confirmSignIn({ challengeResponse: newPassword });
      if (isSignedIn) {
        onSignedIn();
      }
    } catch (err: any) {
      setError(err?.message ?? "Wachtwoord instellen mislukt. Probeer opnieuw.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        bgcolor: "grey.50",
      }}
    >
      <Container maxWidth="xs">
        <Paper elevation={3} sx={{ p: 4, borderRadius: 2 }}>
          <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", mb: 3 }}>
            <BoltIcon sx={{ fontSize: 48, color: "primary.main", mb: 1 }} />
            <Typography variant="h5" fontWeight={700}>
              Energy Dashboard
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {step === "new-password"
                ? "Stel een nieuw wachtwoord in"
                : "Meld aan om uw energiekosten te bekijken"}
            </Typography>
          </Box>

          {error && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {error}
            </Alert>
          )}

          {step === "credentials" ? (
            <Box component="form" onSubmit={handleSignIn}>
              <TextField
                fullWidth
                label="E-mailadres"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoFocus
                sx={{ mb: 2 }}
              />
              <TextField
                fullWidth
                label="Wachtwoord"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                sx={{ mb: 3 }}
              />
              <Button
                type="submit"
                fullWidth
                variant="contained"
                size="large"
                disabled={loading}
                startIcon={loading ? <CircularProgress size={18} color="inherit" /> : null}
              >
                {loading ? "Aanmelden…" : "Aanmelden"}
              </Button>
            </Box>
          ) : (
            <Box component="form" onSubmit={handleNewPassword}>
              <TextField
                fullWidth
                label="Nieuw wachtwoord"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                autoFocus
                sx={{ mb: 3 }}
              />
              <Button
                type="submit"
                fullWidth
                variant="contained"
                size="large"
                disabled={loading}
                startIcon={loading ? <CircularProgress size={18} color="inherit" /> : null}
              >
                {loading ? "Opslaan…" : "Wachtwoord instellen"}
              </Button>
            </Box>
          )}
        </Paper>
      </Container>
    </Box>
  );
}
