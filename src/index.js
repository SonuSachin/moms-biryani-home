
const MENU = {
  "Chicken Biryani": {
    "0.5 Kg": 449,
    "1 Kg": 899,
    "3 Kg": 2499,
    "5 Kg": 4799,
    "10 Kg": 9299
  },
  "Egg Biryani": {
    "0.5 Kg": 369,
    "1 Kg": 699,
    "3 Kg": 1899,
    "5 Kg": 3499,
    "10 Kg": 6499
  },
  "Chicken Curry": {
    "5 Kg": 2699,
    "10 Kg": 4999
  }
};

const ORDER_STATUSES = [
  "Order received",
  "Preparing",
  "Ready for pickup",
  "Dispatched",
  "Delivered",
  "Cancelled"
];

const PAYMENT_STATUSES = [
  "Pending verification",
  "Paid",
  "Payment failed",
  "Refunded"
];

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Content-Type": "application/json"
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: corsHeaders
  });
}

function generateOrderId() {
  return "MBH-" + Date.now().toString(36).toUpperCase();
}

function getBearerToken(request) {
  const auth = request.headers.get("Authorization") || "";
  return auth.startsWith("Bearer ") ? auth.slice(7) : "";
}

async function requireAdmin(request, env) {
  const token = getBearerToken(request);

  if (!env.ADMIN_PASSWORD) {
    return false;
  }

  return token === env.ADMIN_PASSWORD;
}

async function handleRequest(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  // CORS preflight
  if (method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: corsHeaders
    });
  }

  // Health check
  if (path === "/api/health" && method === "GET") {
    return json({
      success: true,
      message: "Mom's Biryani Home API is running",
      timestamp: new Date().toISOString()
    });
  }

  // Customer places order
  if (path === "/api/orders" && method === "POST") {
    try {
      const body = await request.json();

      const {
        customer_name,
        customer_phone,
        delivery_address,
        item_name,
        item_size,
        quantity
      } = body;

      if (
        !customer_name ||
        !customer_phone ||
        !delivery_address ||
        !item_name ||
        !item_size ||
        !quantity
      ) {
        return json({
          success: false,
          message: "Please provide all required order details."
        }, 400);
      }

      const qty = Number(quantity);

      if (!Number.isInteger(qty) || qty < 1 || qty > 50) {
        return json({
          success: false,
          message: "Quantity must be between 1 and 50."
        }, 400);
      }

      if (!MENU[item_name] || !MENU[item_name][item_size]) {
        return json({
          success: false,
          message: "Invalid menu item or size."
        }, 400);
      }

      const unit_price = MENU[item_name][item_size];
      const total_amount = unit_price * qty;
      const order_id = generateOrderId();

      await env.DB.prepare(`
        INSERT INTO orders (
          order_id,
          customer_name,
          customer_phone,
          delivery_address,
          item_name,
          item_size,
          quantity,
          unit_price,
          total_amount,
          payment_status,
          order_status
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        order_id,
        String(customer_name).trim(),
        String(customer_phone).trim(),
        String(delivery_address).trim(),
        item_name,
        item_size,
        qty,
        unit_price,
        total_amount,
        "Pending verification",
        "Order received"
      ).run();

      return json({
        success: true,
        message: "Order placed successfully!",
        order: {
          order_id,
          customer_name,
          customer_phone,
          item_name,
          item_size,
          quantity: qty,
          unit_price,
          total_amount,
          payment_status: "Pending verification",
          order_status: "Order received"
        }
      }, 201);

    } catch (error) {
      return json({
        success: false,
        message: "Unable to place order.",
        error: error.message
      }, 500);
    }
  }

  // Admin login
  if (path === "/api/admin/login" && method === "POST") {
    try {
      const body = await request.json();

      if (!env.ADMIN_PASSWORD) {
        return json({
          success: false,
          message: "Admin password is not configured."
        }, 500);
      }

      if (body.password !== env.ADMIN_PASSWORD) {
        return json({
          success: false,
          message: "Invalid password."
        }, 401);
      }

      return json({
        success: true,
        message: "Admin login successful.",
        token: env.ADMIN_PASSWORD
      });

    } catch (error) {
      return json({
        success: false,
        message: "Invalid login request."
      }, 400);
    }
  }

  // Admin: Get all orders
  if (path === "/api/admin/orders" && method === "GET") {
    if (!(await requireAdmin(request, env))) {
      return json({
        success: false,
        message: "Unauthorized."
      }, 401);
    }

    try {
      const result = await env.DB.prepare(`
        SELECT *
        FROM orders
        ORDER BY id DESC
      `).all();

      return json({
        success: true,
        count: result.results.length,
        orders: result.results
      });

    } catch (error) {
      return json({
        success: false,
        message: "Unable to fetch orders.",
        error: error.message
      }, 500);
    }
  }

  // Admin: Update order/payment status
  if (path.startsWith("/api/admin/orders/") && method === "PATCH") {
    if (!(await requireAdmin(request, env))) {
      return json({
        success: false,
        message: "Unauthorized."
      }, 401);
    }

    try {
      const orderId = decodeURIComponent(
        path.replace("/api/admin/orders/", "")
      );

      const body = await request.json();

      const order_status = body.order_status;
      const payment_status = body.payment_status;

      if (
        order_status &&
        !ORDER_STATUSES.includes(order_status)
      ) {
        return json({
          success: false,
          message: "Invalid order status."
        }, 400);
      }

      if (
        payment_status &&
        !PAYMENT_STATUSES.includes(payment_status)
      ) {
        return json({
          success: false,
          message: "Invalid payment status."
        }, 400);
      }

      if (!order_status && !payment_status) {
        return json({
          success: false,
          message: "Provide an order status or payment status."
        }, 400);
      }

      const existing = await env.DB.prepare(`
        SELECT order_id
        FROM orders
        WHERE order_id = ?
      `).bind(orderId).first();

      if (!existing) {
        return json({
          success: false,
          message: "Order not found."
        }, 404);
      }

      await env.DB.prepare(`
        UPDATE orders
        SET
          order_status = COALESCE(?, order_status),
          payment_status = COALESCE(?, payment_status),
          updated_at = CURRENT_TIMESTAMP
        WHERE order_id = ?
      `).bind(
        order_status || null,
        payment_status || null,
        orderId
      ).run();

      const updated = await env.DB.prepare(`
        SELECT *
        FROM orders
        WHERE order_id = ?
      `).bind(orderId).first();

      return json({
        success: true,
        message: "Order updated successfully.",
        order: updated
      });

    } catch (error) {
      return json({
        success: false,
        message: "Unable to update order.",
        error: error.message
      }, 500);
    }
  }

  // Admin: Export orders as CSV
  if (path === "/api/admin/export.csv" && method === "GET") {
    if (!(await requireAdmin(request, env))) {
      return json({
        success: false,
        message: "Unauthorized."
      }, 401);
    }

    try {
      const result = await env.DB.prepare(`
        SELECT *
        FROM orders
        ORDER BY id DESC
      `).all();

      const columns = [
        "order_id",
        "customer_name",
        "customer_phone",
        "delivery_address",
        "item_name",
        "item_size",
        "quantity",
        "unit_price",
        "total_amount",
        "payment_status",
        "order_status",
        "created_at",
        "updated_at"
      ];

      function escapeCSV(value) {
        const text = String(value ?? "");
        return '"' + text.replace(/"/g, '""') + '"';
      }

      const rows = [
        columns.join(","),
        ...result.results.map(row =>
          columns.map(column => escapeCSV(row[column])).join(",")
        )
      ];

      return new Response(rows.join("\n"), {
        status: 200,
        headers: {
          ...corsHeaders,
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="moms-biryani-orders.csv"'
        }
      });

    } catch (error) {
      return json({
        success: false,
        message: "Unable to export orders.",
        error: error.message
      }, 500);
    }
  }

  // Unknown route
  return json({
    success: false,
    message: "API endpoint not found."
  }, 404);
}

export default {
  fetch(request, env) {
    return handleRequest(request, env);
  }
};
