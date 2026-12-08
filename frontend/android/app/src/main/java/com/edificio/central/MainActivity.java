package com.edificio.central;

import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import com.getcapacitor.WebViewLocalServer;
import java.io.IOException;
import java.io.InputStream;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        bridge.setWebViewClient(new RutasEstaticasClient(bridge));
    }

    /**
     * Capacitor responde a toda ruta sin extensión (/copropietarios/, /expensas/…) con el
     * index.html de la raíz, pensando en una app de una sola página. El export de Next genera
     * un HTML por ruta (copropietarios/index.html), así que aquí se entrega el de cada página.
     * Si no existe, sigue el comportamiento normal de Capacitor.
     */
    private static class RutasEstaticasClient extends BridgeWebViewClient {

        private final Bridge bridge;

        RutasEstaticasClient(Bridge bridge) {
            super(bridge);
            this.bridge = bridge;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            WebResourceResponse pagina = paginaDeRuta(request);
            return pagina != null ? pagina : super.shouldInterceptRequest(view, request);
        }

        private WebResourceResponse paginaDeRuta(WebResourceRequest request) {
            Uri url = request.getUrl();
            String path = url.getPath();
            String ultimo = url.getLastPathSegment();
            if (!"GET".equalsIgnoreCase(request.getMethod())
                || !bridge.getHost().equalsIgnoreCase(url.getHost())
                || path == null
                || path.equals("/")
                || (ultimo != null && ultimo.contains("."))) {
                return null;
            }

            String archivo = "public" + (path.endsWith("/") ? path : path + "/") + "index.html";
            InputStream html;
            try {
                html = bridge.getContext().getAssets().open(archivo);
            } catch (IOException e) {
                return null; // Ruta sin página propia: la resuelve Capacitor
            }

            WebViewLocalServer servidor = bridge.getLocalServer();
            if (servidor != null) {
                html = servidor.getJavaScriptInjectedStream(html);
            }
            return new WebResourceResponse("text/html", "UTF-8", html);
        }
    }
}
