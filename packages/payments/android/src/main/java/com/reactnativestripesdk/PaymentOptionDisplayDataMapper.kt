package com.reactnativestripesdk

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.drawable.Drawable
import android.util.Base64
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.TextUnit
import androidx.core.graphics.createBitmap
import androidx.core.graphics.drawable.DrawableCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import com.reactnativestripesdk.utils.mapFromPaymentSheetBillingDetails
import com.stripe.android.core.reactnative.ReactNativeSdkInternal
import com.stripe.android.paymentelement.EmbeddedPaymentElement
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import androidx.compose.ui.graphics.Color as ComposeColor

/**
 * Serialize Stripe's PaymentOptionDisplayData into a WritableMap
 * that can be sent over the RN bridge.
 */
@OptIn(ReactNativeSdkInternal::class)
suspend fun EmbeddedPaymentElement.PaymentOptionDisplayData.toWritableMap(isSystemDarkTheme: Boolean): WritableMap =
  Arguments.createMap().apply {
    putString("label", label)
    putString("paymentMethodType", paymentMethodType)
    putMap("billingDetails", mapFromPaymentSheetBillingDetails(billingDetails))

    val mandateTextHTML = mandateText?.toHtmlString()
    if (!mandateTextHTML.isNullOrEmpty()) {
      putString("mandateHTML", mandateTextHTML)
    } else {
      putNull("mandateHTML")
    }

    // Load image off the main thread with a timeout
    val imageBase64 =
      try {
        withContext(Dispatchers.Default) {
          val drawable =
            withTimeout(IMAGE_LOAD_TIMEOUT_MS) {
              withContext(Dispatchers.IO) {
                loadIcon(isSystemDarkTheme)
              }
            }
          getBitmapFromDrawable(drawable)?.let { bitmap ->
            getBase64FromBitmap(bitmap)
          } ?: ""
        }
      } catch (_: Exception) {
        // If loading the icon fails or times out, return empty string
        ""
      }
    putString("image", imageBase64)
  }

fun AnnotatedString.toHtmlString(): String {
  val htmlBuilder = StringBuilder()
  var currentIndex = 0

  val allAnnotations = mutableListOf<AnnotationInfo>()

  spanStyles.forEach { range ->
    allAnnotations.add(
      AnnotationInfo(
        start = range.start,
        end = range.end,
        type = AnnotationType.SPAN_STYLE,
        data = range.item,
      ),
    )
  }

  getStringAnnotations(0, length).forEach { range ->
    allAnnotations.add(
      AnnotationInfo(
        start = range.start,
        end = range.end,
        type = AnnotationType.STRING_ANNOTATION,
        data = range,
      ),
    )
  }

  getLinkAnnotations(0, length).forEach { range ->
    allAnnotations.add(
      AnnotationInfo(
        start = range.start,
        end = range.end,
        type = AnnotationType.LINK_ANNOTATION,
        data = range,
      ),
    )
  }

  allAnnotations.sortWith(compareBy({ it.start }, { -it.end }))

  val openTags = mutableListOf<TagInfo>()

  while (currentIndex < length) {
    openTags
      .filter { it.end == currentIndex }
      .reversed()
      .forEach { tagInfo ->
        htmlBuilder.append(tagInfo.closeTag)
        openTags.remove(tagInfo)
      }

    allAnnotations.filter { it.start == currentIndex }.forEach { annotation ->
      when (annotation.type) {
        AnnotationType.SPAN_STYLE -> {
          val spanStyle = annotation.data as SpanStyle
          val tags = getHtmlTagsForSpanStyle(spanStyle)
          tags.forEach { (openTag, closeTag) ->
            htmlBuilder.append(openTag)
            openTags.add(TagInfo(annotation.end, closeTag))
          }
        }
        AnnotationType.STRING_ANNOTATION -> {
          val stringAnnotation = annotation.data as AnnotatedString.Range<*>
          when (stringAnnotation.tag) {
            "URL", "LINK_TAG" -> {
              val url = stringAnnotation.item
              htmlBuilder.append("<a href=\"${escapeHtml(url as String)}\">")
              openTags.add(TagInfo(annotation.end, "</a>"))
            }
          }
        }
        AnnotationType.LINK_ANNOTATION -> {
          val linkAnnotation = annotation.data as AnnotatedString.Range<*>
          when (val linkItem = linkAnnotation.item) {
            is LinkAnnotation.Url -> {
              htmlBuilder.append("<a href=\"${escapeHtml(linkItem.url)}\">")
              openTags.add(TagInfo(annotation.end, "</a>"))
            }
          }
        }
      }
    }

    htmlBuilder.append(escapeHtml(text[currentIndex].toString()))
    currentIndex++
  }

  openTags.reversed().forEach { tagInfo ->
    htmlBuilder.append(tagInfo.closeTag)
  }

  return htmlBuilder.toString()
}

private fun getHtmlTagsForSpanStyle(spanStyle: SpanStyle): List<Pair<String, String>> {
  val tags = mutableListOf<Pair<String, String>>()

  if (spanStyle.fontWeight == FontWeight.Bold ||
    (spanStyle.fontWeight?.weight ?: 0) >= FontWeight.Bold.weight
  ) {
    tags.add("<b>" to "</b>")
  }

  if (spanStyle.fontStyle == FontStyle.Italic) {
    tags.add("<i>" to "</i>")
  }

  spanStyle.color.takeIf { it != ComposeColor.Unspecified }?.let { color ->
    val hexColor = String.format("#%06X", RGB_MASK and color.toArgb())
    tags.add("<font color=\"$hexColor\">" to "</font>")
  }

  spanStyle.fontSize.takeIf { it != TextUnit.Unspecified }?.let { fontSize ->
    val emSize = fontSize.value / DEFAULT_FONT_SIZE_SP
    tags.add("<span style=\"font-size: ${emSize}em;\">" to "</span>")
  }

  spanStyle.textDecoration?.let { decoration ->
    if (decoration.contains(TextDecoration.Underline)) {
      tags.add("<u>" to "</u>")
    }
    if (decoration.contains(TextDecoration.LineThrough)) {
      tags.add("<s>" to "</s>")
    }
  }

  spanStyle.background.takeIf { it != ComposeColor.Unspecified }?.let { bgColor ->
    val hexBgColor = String.format("#%06X", RGB_MASK and bgColor.toArgb())
    tags.add("<span style=\"background-color: $hexBgColor;\">" to "</span>")
  }

  return tags
}

private fun escapeHtml(text: String): String =
  text
    .replace("&", "&amp;")
    .replace("<", "&lt;")
    .replace(">", "&gt;")
    .replace("\"", "&quot;")
    .replace("'", "&#39;")

private data class AnnotationInfo(
  val start: Int,
  val end: Int,
  val type: AnnotationType,
  val data: Any,
)

private enum class AnnotationType {
  SPAN_STYLE,
  STRING_ANNOTATION,
  LINK_ANNOTATION,
}

private data class TagInfo(
  val end: Int,
  val closeTag: String,
)

private fun getBitmapFromDrawable(drawable: Drawable): Bitmap? {
  val drawableCompat = DrawableCompat.wrap(drawable).mutate()
  val width =
    if (drawableCompat.intrinsicWidth > 0) {
      drawableCompat.intrinsicWidth
    } else {
      drawableCompat.bounds.width()
    }
  val height =
    if (drawableCompat.intrinsicHeight > 0) {
      drawableCompat.intrinsicHeight
    } else {
      drawableCompat.bounds.height()
    }
  if (width <= 0 || height <= 0) return null
  val bitmap = createBitmap(width, height, Bitmap.Config.ARGB_8888)
  bitmap.eraseColor(Color.TRANSPARENT)
  val canvas = Canvas(bitmap)
  drawableCompat.setBounds(0, 0, canvas.width, canvas.height)
  drawableCompat.draw(canvas)
  return bitmap
}

private fun getBase64FromBitmap(bitmap: Bitmap?): String? {
  if (bitmap == null) return null
  val stream = java.io.ByteArrayOutputStream()
  bitmap.compress(Bitmap.CompressFormat.PNG, BITMAP_COMPRESS_QUALITY, stream)
  return Base64.encodeToString(stream.toByteArray(), Base64.DEFAULT)
}

private const val IMAGE_LOAD_TIMEOUT_MS = 5_000L
private const val RGB_MASK = 0xFFFFFF
private const val DEFAULT_FONT_SIZE_SP = 16f
private const val BITMAP_COMPRESS_QUALITY = 100
